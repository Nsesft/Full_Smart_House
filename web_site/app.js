const SUPABASE_URL = "https://rftleajtbfjouemmqozb.supabase.co";
const SUPABASE_KEY = "sb_publishable_jbp0lP1iz7nh50Qmct9npQ_BY47aj6l";
const POLL_INTERVAL_MS = 2500;

// Update this to your ESP32-S3 camera IP (or set ?cam=http://192.168.x.x in the URL).
const queryCamBase = new URLSearchParams(window.location.search).get("cam");
const CAMERA_BASE_URL = (queryCamBase || "http://192.168.129.126").replace(/\/+$/, "");
const CAMERA_STREAM_URL = `${CAMERA_BASE_URL}:81/stream`;
const CAMERA_CAPTURE_URL = `${CAMERA_BASE_URL}/capture`;

const headers = {
  "apikey": SUPABASE_KEY,
  "Content-Type": "application/json",
  "Prefer": "return=representation"
};

const tempEl = document.getElementById("temp-value");
const humidityEl = document.getElementById("humidity-value");
const tempTimeEl = document.getElementById("temp-time");
const statusTextEl = document.getElementById("status-text");
const lightStateTextEl = document.getElementById("light-state-text");
const armedStatusTextEl = document.getElementById("armed-status-text");
const badgeEl = document.getElementById("connection-badge");

const cameraFeedEl = document.getElementById("camera-feed");
const cameraFallbackEl = document.getElementById("camera-fallback");
const cameraStatusTextEl = document.getElementById("camera-status-text");
const cameraHostTextEl = document.getElementById("camera-host-text");
const cameraModeTextEl = document.getElementById("camera-mode-text");

const btnLightOn = document.getElementById("btn-light-on");
const btnLightOff = document.getElementById("btn-light-off");
const btnArmDoor = document.getElementById("btn-arm-door");
const btnCamStream = document.getElementById("btn-cam-stream");
const btnCamSnap = document.getElementById("btn-cam-snap");
const btnCamReload = document.getElementById("btn-cam-reload");

let controlState = {
  id: 1,
  light_on: false,
  arm_on_door_open: false
};

let cameraMode = "stream";

function setCameraStream() {
  cameraMode = "stream";
  cameraFallbackEl.hidden = true;
  cameraStatusTextEl.textContent = "Connecting to MJPEG stream...";
  cameraModeTextEl.textContent = "Mode: MJPEG Stream";
  cameraHostTextEl.textContent = `Target: ${CAMERA_STREAM_URL}`;
  cameraFeedEl.src = `${CAMERA_STREAM_URL}?t=${Date.now()}`;
}

function setCameraSnapshot() {
  cameraMode = "snapshot";
  cameraFallbackEl.hidden = true;
  cameraStatusTextEl.textContent = "Capturing snapshot...";
  cameraModeTextEl.textContent = "Mode: Snapshot";
  cameraHostTextEl.textContent = `Target: ${CAMERA_CAPTURE_URL}`;
  cameraFeedEl.src = `${CAMERA_CAPTURE_URL}?t=${Date.now()}`;
}

cameraFeedEl.addEventListener("load", () => {
  cameraFallbackEl.hidden = true;
  cameraStatusTextEl.textContent =
    cameraMode === "stream"
      ? `Live stream active (${new Date().toLocaleTimeString()})`
      : `Snapshot updated (${new Date().toLocaleTimeString()})`;
});

cameraFeedEl.addEventListener("error", () => {
  cameraFallbackEl.hidden = false;
  cameraStatusTextEl.textContent = "Stream unreachable";
});

function renderControlUI() {
  lightStateTextEl.textContent = `Current state: ${controlState.light_on ? "ON" : "OFF"}`;

  if (controlState.arm_on_door_open) {
    armedStatusTextEl.textContent =
      "ARMED — waiting for the door to open once, then the light will turn ON automatically.";
    btnArmDoor.textContent = "Armed (Click to Cancel)";
    btnArmDoor.classList.add("is-armed");
    badgeEl.textContent = "Door Armed";
    badgeEl.classList.add("armed");
  } else {
    armedStatusTextEl.textContent =
      "Disarmed — push the button to turn the light ON after the first time the door opens.";
    btnArmDoor.textContent = "Arm for Next Door Open";
    btnArmDoor.classList.remove("is-armed");
    badgeEl.textContent = "Live";
    badgeEl.classList.remove("armed");
  }
}

async function fetchLatestSensorData() {
  const url = `${SUPABASE_URL}/rest/v1/sensor_data?select=id,created_at,temperature,humidity&order=id.desc&limit=1`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`sensor_data fetch failed (${res.status})`);
  }
  const rows = await res.json();
  if (!rows.length) return null;
  return rows[0];
}

async function fetchControlState() {
  const url = `${SUPABASE_URL}/rest/v1/light_control?id=eq.1&select=*`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`light_control fetch failed (${res.status})`);
  }
  const rows = await res.json();
  if (rows.length > 0) {
    controlState = rows[0];
    renderControlUI();
  }
}

async function patchControlState(patchObj) {
  const url = `${SUPABASE_URL}/rest/v1/light_control?id=eq.1`;
  const res = await fetch(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify(patchObj)
  });
  if (!res.ok) {
    throw new Error(`light_control update failed (${res.status})`);
  }
  const rows = await res.json();
  if (rows.length > 0) {
    controlState = rows[0];
    renderControlUI();
  }
}

function renderSensorRow(row) {
  if (!row) return;

  if (typeof row.temperature === "number" && !Number.isNaN(row.temperature)) {
    tempEl.textContent = `${row.temperature.toFixed(1)} °C`;
  }
  if (typeof row.humidity === "number" && !Number.isNaN(row.humidity)) {
    humidityEl.textContent = `${row.humidity.toFixed(1)} %`;
  }

  const timestamp = row.created_at || row.timestamp;
  if (timestamp) {
    tempTimeEl.textContent = `Last update: ${new Date(timestamp).toLocaleTimeString()}`;
  } else {
    tempTimeEl.textContent = `Row #${row.id ?? "latest"}`;
  }
}

async function refreshAll() {
  try {
    await fetchControlState();
    const latest = await fetchLatestSensorData();
    if (latest) {
      renderSensorRow(latest);
    }
    statusTextEl.textContent = `Synced with Supabase at ${new Date().toLocaleTimeString()}`;
  } catch (err) {
    console.error(err);
    statusTextEl.textContent = `Sync error: ${err.message}`;
  }
}

btnLightOn.addEventListener("click", async () => {
  try {
    await patchControlState({ light_on: true });
  } catch (err) {
    statusTextEl.textContent = `Failed to turn light ON: ${err.message}`;
  }
});

btnLightOff.addEventListener("click", async () => {
  try {
    await patchControlState({ light_on: false });
  } catch (err) {
    statusTextEl.textContent = `Failed to turn light OFF: ${err.message}`;
  }
});

btnArmDoor.addEventListener("click", async () => {
  try {
    const nextArmed = !controlState.arm_on_door_open;
    await patchControlState({ arm_on_door_open: nextArmed });
  } catch (err) {
    statusTextEl.textContent = `Failed to toggle arm state: ${err.message}`;
  }
});

btnCamStream.addEventListener("click", setCameraStream);
btnCamSnap.addEventListener("click", setCameraSnapshot);
btnCamReload.addEventListener("click", () => {
  if (cameraMode === "snapshot") {
    setCameraSnapshot();
  } else {
    setCameraStream();
  }
});

setCameraStream();
refreshAll();
setInterval(refreshAll, POLL_INTERVAL_MS);
```[cite: 3, 9]

### `cpp_files/Web_Site.cpp`

```cpp
#include "Web_Site.h"
#include "IR_Remote_Control.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

//constexpr char* ssid = "Ziggo4754005";
//constexpr char* password = "xk8tzu6upfpxaDja";
constexpr char* ssid = "WiFi-2.4-2665";
constexpr char* password = "FC4BCE6BAF";

const char* serverURL = "https://rftleajtbfjouemmqozb.supabase.co/rest/v1/";
const char* supabaseKey = "<paste full sb_publishable_... key from Supabase>";

const unsigned long sendInterval = 5000;
const unsigned long pollInterval = 2000;

void Web_Site::begin() {
	Serial.println();
	Serial.print("Connecting to WiFi");

	WiFi.begin(ssid, password);

	while (WiFi.status() != WL_CONNECTED) {
		delay(500);
		Serial.print(".");
	}

	Serial.println("\nWiFi connected!");
	Serial.print("IP address: ");
	Serial.println(WiFi.localIP());

	configTzTime("CET-1CEST,M3.5.0,M10.5.0/3", "pool.ntp.org", "time.nist.gov");

	struct tm timeinfo;
	int retries = 0;
	while (!getLocalTime(&timeinfo) && retries < 20) {
		delay(500);
		Serial.print(".");
		retries++;
	}
	Serial.println(retries < 20 ? "\nTime synced!" : "\nNTP sync failed");
}

void Web_Site::send_data(DHT_Sensor& dht_sensor) {
	static unsigned long lastSend = 0;

	if (millis() - lastSend >= sendInterval) {
		lastSend = millis();

		if (WiFi.status() != WL_CONNECTED) {
			Serial.println("WiFi disconnected");
			return;
		}

		float temperature = dht_sensor.read_temperature();
		float humidity = dht_sensor.read_humidity();

		String json = "{";
		json += "\"temperature\":" + String(temperature, 2) + ",";
		json += "\"humidity\":" + String(humidity, 2);
		json += "}";

		WiFiClientSecure client;
		client.setInsecure();

		HTTPClient http;
		String endpoint = String(serverURL) + "sensor_data";

		http.begin(client, endpoint);
		http.addHeader("Content-Type", "application/json");
		http.addHeader("apikey", supabaseKey);
		http.addHeader("Prefer", "return=minimal");

		int httpCode = http.POST(json);

		Serial.print("HTTP status: ");
		Serial.println(httpCode);

		if (httpCode > 0) {
			String response = http.getString();
			if (response.length() > 0) {
				Serial.println(response);
			}
		} else {
			Serial.print("POST failed: ");
			Serial.println(http.errorToString(httpCode));
		}

		http.end();
	}
}

void Web_Site::set_light_and_disarm_door(bool light_on, bool arm_on_door_open) {
	if (WiFi.status() != WL_CONNECTED) {
		Serial.println("WiFi disconnected (PATCH skipped)");
		return;
	}

	WiFiClientSecure client;
	client.setInsecure();

	HTTPClient http;
	String endpoint = String(serverURL) + "light_control?id=eq.1";

	String body = "{\"light_on\":";
	body += (light_on ? "true" : "false");
	body += ",\"arm_on_door_open\":";
	body += (arm_on_door_open ? "true" : "false");
	body += "}";

	http.begin(client, endpoint);
	http.addHeader("Content-Type", "application/json");
	http.addHeader("apikey", supabaseKey);
	http.addHeader("Prefer", "return=minimal");

	int httpCode = http.PATCH(body);
	Serial.print("Light control PATCH status: ");
	Serial.println(httpCode);

	http.end();
}

void Web_Site::sync_light_control(IR_Remote_Control& remote_control, bool door_opened_event) {
	static unsigned long lastPoll = 0;
	static bool hasSyncedOnce = false;
	static bool lastLightState = false;
	static bool armedForDoorOpen = false;

	if (door_opened_event && armedForDoorOpen) {
		Serial.println("Door opened while armed -> turning light ON and disarming");
		armedForDoorOpen = false;
		lastLightState = true;
		remote_control.turn_on();
		set_light_and_disarm_door(true, false);
		return;
	}

	if (millis() - lastPoll < pollInterval) {
		return;
	}
	lastPoll = millis();

	if (WiFi.status() != WL_CONNECTED) {
		Serial.println("WiFi disconnected (light sync skipped)");
		return;
	}

	WiFiClientSecure client;
	client.setInsecure();

	HTTPClient http;
	String endpoint = String(serverURL) + "light_control?id=eq.1&select=light_on,arm_on_door_open";

	http.begin(client, endpoint);
	http.addHeader("apikey", supabaseKey);

	int httpCode = http.GET();

	if (httpCode == HTTP_CODE_OK) {
		String payload = http.getString();

		int lightPos = payload.indexOf("\"light_on\"");
		bool desiredLightOn = lastLightState;
		if (lightPos != -1) {
			int colonPos = payload.indexOf(":", lightPos);
			String afterColon = payload.substring(colonPos + 1);
			afterColon.trim();
			desiredLightOn = afterColon.startsWith("true");
		}

		int armPos = payload.indexOf("\"arm_on_door_open\"");
		if (armPos != -1) {
			int colonPos = payload.indexOf(":", armPos);
			String afterColon = payload.substring(colonPos + 1);
			afterColon.trim();
			armedForDoorOpen = afterColon.startsWith("true");
		}

		if (!hasSyncedOnce) {
			lastLightState = desiredLightOn;
			hasSyncedOnce = true;
		} else if (desiredLightOn != lastLightState) {
			lastLightState = desiredLightOn;
			if (desiredLightOn) {
				Serial.println("Web command: Light ON");
				remote_control.turn_on();
			} else {
				Serial.println("Web command: Light OFF");
				remote_control.turn_off();
			}
		}
	} else if (httpCode > 0) {
		Serial.print("Light control GET status: ");
		Serial.println(httpCode);
	} else {
		Serial.print("Light control GET failed: ");
		Serial.println(http.errorToString(httpCode));
	}

	http.end();
}

String Web_Site::get_real_time() {
	struct tm timeinfo;

	if (getLocalTime(&timeinfo)) {
		char buf[32];
		strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S%z", &timeinfo);
		return String(buf);
	}

	return "";
}

