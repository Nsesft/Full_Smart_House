#include <Arduino.h>
#include "camera_pins.h"
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include <WiFi.h>
#include <ESPmDNS.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <cstring>

#include <Pet_Control_inferencing.h>
#include "edge-impulse-sdk/dsp/image/image.hpp"

#ifndef LED_GPIO_NUM
#define LED_GPIO_NUM 4
#endif

// Set to 1 to verify Edge Impulse init/inference on a zeroed PSRAM buffer first.
// Set to 0 once stable to run on live QVGA JPEG frames.
#define TEST_DUMMY_INFERENCE 1

//constexpr const char *ssid = "WiFi-2.4-2665";
//constexpr const char *password = "FC4BCE6BAF";
constexpr const char *ssid = "Ziggo4754005";
constexpr const char *password = "xk8tzu6upfpxaDja";


void startCameraServer();
void setupLedFlash(int pin);

extern volatile bool isStreaming;

static uint8_t *snapshot_buf = nullptr;
static size_t snapshot_cap = 0;

static uint8_t *model_buf = nullptr;
static size_t model_cap = 0;

static SemaphoreHandle_t cam_mutex = nullptr;
static TaskHandle_t detection_task_handle = nullptr;
static const unsigned long DETECTION_INTERVAL_MS = 5000;
static bool has_psram = false;

static void checkHeap(const char *stage) {
  Serial.printf("[HEAP %s] INT free=%u largest=%u | SPIRAM free=%u largest=%u\n",
                stage,
                static_cast<unsigned>(heap_caps_get_free_size(MALLOC_CAP_INTERNAL)),
                static_cast<unsigned>(heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL)),
                static_cast<unsigned>(heap_caps_get_free_size(MALLOC_CAP_SPIRAM)),
                static_cast<unsigned>(heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM)));
  Serial.flush();
}

static int ei_camera_get_data(size_t offset, size_t length, float *out_ptr) {
  const size_t total_pixels = EI_CLASSIFIER_INPUT_WIDTH * EI_CLASSIFIER_INPUT_HEIGHT;
  if (offset >= total_pixels || model_buf == nullptr) {
    return -1;
  }
  if (offset + length > total_pixels) {
    length = total_pixels - offset;
  }

  size_t pixel_ix = offset * 3;
  for (size_t i = 0; i < length; i++) {
    out_ptr[i] = (static_cast<uint32_t>(model_buf[pixel_ix + 2]) << 16) |
                 (static_cast<uint32_t>(model_buf[pixel_ix + 1]) << 8) |
                 static_cast<uint32_t>(model_buf[pixel_ix]);
    pixel_ix += 3;
  }
  return 0;
}

static bool ensure_psram_buf(uint8_t **buf, size_t *cap, size_t needed) {
  if (needed == 0) {
    return false;
  }
  // Pad by 256 bytes and align to 32 bytes to guard against decoder/DMA edge writes.
  const size_t padded = ((needed + 256 + 31) / 32) * 32;
  if (*buf != nullptr && padded <= *cap) {
    return true;
  }

  uint8_t *new_buf = nullptr;
  if (has_psram) {
    new_buf = static_cast<uint8_t *>(
        heap_caps_aligned_alloc(32, padded, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
  }
  if (!new_buf) {
    return false;
  }
  memset(new_buf, 0, padded);

  if (*buf != nullptr) {
    heap_caps_free(*buf);
  }
  *buf = new_buf;
  *cap = padded;
  return true;
}

static void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);
  WiFi.begin(ssid, password);

  Serial.print("Connecting to Wi-Fi");
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Wi-Fi connected. IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Wi-Fi connection timed out; will retry.");
  }
}

static void printInferenceResult(const ei_impulse_result_t &result) {
#if EI_CLASSIFIER_OBJECT_DETECTION == 1
  bool found = false;
  for (uint32_t i = 0; i < result.bounding_boxes_count; i++) {
    const auto bb = result.bounding_boxes[i];
    if (bb.value > 0.1f) {
      found = true;
      Serial.printf("Detected: %s (%.2f) [x:%u, y:%u, w:%u, h:%u]\n",
                    bb.label, bb.value, bb.x, bb.y, bb.width, bb.height);
    }
  }
  if (!found) {
    Serial.println("No object detected");
  }
#else
  for (uint16_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
    Serial.printf("%s: %.2f  ",
                  ei_classifier_inferencing_categories[i],
                  result.classification[i].value);
  }
  Serial.println();
#endif
}

static void runCatDetectionOnce() {
  if (isStreaming) {
    return;
  }

  checkHeap("pre_detection");

  const size_t model_rgb_size =
      static_cast<size_t>(EI_CLASSIFIER_INPUT_WIDTH) *
      static_cast<size_t>(EI_CLASSIFIER_INPUT_HEIGHT) * 3;

  if (!ensure_psram_buf(&model_buf, &model_cap, model_rgb_size)) {
    Serial.println("PSRAM model_buf allocation failed");
    return;
  }

#if TEST_DUMMY_INFERENCE
  memset(model_buf, 0, model_rgb_size);
#else
  if (cam_mutex && xSemaphoreTake(cam_mutex, pdMS_TO_TICKS(250)) != pdTRUE) {
    return;
  }

  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    if (cam_mutex) xSemaphoreGive(cam_mutex);
    Serial.println("Camera capture failed");
    return;
  }

  const int w = fb->width;
  const int h = fb->height;
  const pixformat_t fmt = fb->format;
  const size_t fb_len = fb->len;

  if (w <= 0 || h <= 0 || fb_len == 0 || fmt != PIXFORMAT_JPEG) {
    esp_camera_fb_return(fb);
    if (cam_mutex) xSemaphoreGive(cam_mutex);
    Serial.printf("Invalid frame (w=%d, h=%d, len=%u, fmt=%d)\n",
                  w, h, static_cast<unsigned>(fb_len), static_cast<int>(fmt));
    return;
  }

  const size_t raw_rgb_size = static_cast<size_t>(w) * static_cast<size_t>(h) * 3;
  if (!ensure_psram_buf(&snapshot_buf, &snapshot_cap, raw_rgb_size)) {
    esp_camera_fb_return(fb);
    if (cam_mutex) xSemaphoreGive(cam_mutex);
    Serial.println("PSRAM snapshot_buf allocation failed");
    return;
  }

  const bool converted = fmt2rgb888(fb->buf, fb_len, fmt, snapshot_buf);
  esp_camera_fb_return(fb);
  if (cam_mutex) xSemaphoreGive(cam_mutex);

  if (!converted) {
    Serial.println("Conversion to RGB888 failed");
    return;
  }

  ei::image::processing::crop_and_interpolate_rgb888(
      snapshot_buf, w, h,
      model_buf, EI_CLASSIFIER_INPUT_WIDTH, EI_CLASSIFIER_INPUT_HEIGHT);
#endif

  ei::signal_t signal;
  signal.total_length = EI_CLASSIFIER_INPUT_WIDTH * EI_CLASSIFIER_INPUT_HEIGHT;
  signal.get_data = &ei_camera_get_data;

  ei_impulse_result_t result = {0};
  checkHeap("pre_run_classifier");
  const EI_IMPULSE_ERROR err = run_classifier(&signal, &result, false);
  if (err != EI_IMPULSE_OK) {
    Serial.printf("ERR: run_classifier failed (%d)\n", err);
    return;
  }

  printInferenceResult(result);
}

static void detectionTask(void *arg) {
  (void)arg;
  // Let Wi-Fi, mDNS, and HTTP servers settle before first model init.
  vTaskDelay(pdMS_TO_TICKS(2000));

  for (;;) {
    if (WiFi.status() == WL_CONNECTED && !isStreaming) {
      runCatDetectionOnce();
    }
    vTaskDelay(pdMS_TO_TICKS(DETECTION_INTERVAL_MS));
  }
}

void setup() {
  Serial.begin(115200);
  Serial.setDebugOutput(true);
  delay(500);
  Serial.println();

  has_psram = psramFound() && (ESP.getPsramSize() > 0);
  Serial.printf("Heap free: %u | PSRAM found: %s | PSRAM size: %u | PSRAM free: %u\n",
                static_cast<unsigned>(ESP.getFreeHeap()),
                has_psram ? "YES" : "NO",
                static_cast<unsigned>(ESP.getPsramSize()),
                static_cast<unsigned>(ESP.getFreePsram()));

  checkHeap("boot");
  cam_mutex = xSemaphoreCreateMutex();

  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  config.jpeg_quality = 14;
  config.fb_count = has_psram ? 2 : 1;
  config.fb_location = has_psram ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  config.frame_size = FRAMESIZE_QVGA;

  const esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x\n", err);
    while (true) {
      delay(1000);
    }
  }
  checkHeap("after_camera_init");

  sensor_t *s = esp_camera_sensor_get();
  if (s != nullptr) {
    if (s->id.PID == OV3660_PID) {
      s->set_vflip(s, 1);
      s->set_brightness(s, 1);
      s->set_saturation(s, -2);
    }
    if (config.pixel_format == PIXFORMAT_JPEG) {
      s->set_framesize(s, FRAMESIZE_QVGA);
    }
  }

  setupLedFlash(LED_GPIO_NUM);
  connectWiFi();
  checkHeap("after_wifi");

  startCameraServer();
  checkHeap("after_camera_server");

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Camera Ready! Use 'http://");
    Serial.print(WiFi.localIP());
    Serial.println("' to connect");

    if (MDNS.begin("esp32cam")) {
      Serial.println("mDNS responder started: http://esp32cam.local");
    }
  }
  checkHeap("end_setup");

  xTaskCreatePinnedToCore(
      detectionTask,
      "ei_detect",
      16384,
      nullptr,
      2,
      &detection_task_handle,
      1);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
  }
  delay(500);
}
