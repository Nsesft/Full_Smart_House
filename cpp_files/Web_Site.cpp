#include "Web_Site.h"
#include "IR_Remote_Control.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

namespace {
constexpr char* WIFI_SSID = "Ziggo4754005";
constexpr char* WIFI_PASSWORD = "xk8tzu6upfpxaDja";
// constexpr char* WIFI_SSID = "WiFi-2.4-2665";
// constexpr char* WIFI_PASSWORD = "FC4BCE6BAF";

constexpr char* SUPABASE_URL = "https://rftleajtbfjouemmqozb.supabase.co";
constexpr char* SUPABASE_KEY = "sb_publishable_jbp0lP1iz7nh50Qmct9npQ_BY47aj6l";

constexpr unsigned long SEND_INTERVAL_MS = 5000;
constexpr unsigned long POLL_INTERVAL_MS = 2000;

void configureSupabaseHeaders(HTTPClient& http, bool preferMinimal = false) {
	http.addHeader("Content-Type", "application/json");
	http.addHeader("apikey", SUPABASE_KEY);
	http.addHeader("Authorization", String("Bearer ") + SUPABASE_KEY);
	if (preferMinimal) {
		http.addHeader("Prefer", "return=minimal");
	}
}

bool extractJsonBool(const String& payload, const char* key, bool fallback) {
	String needle = String("\"") + key + "\"";
	int keyPos = payload.indexOf(needle);
	if (keyPos == -1) {
		return fallback;
	}
	int colonPos = payload.indexOf(":", keyPos + needle.length());
	if (colonPos == -1) {
		return fallback;
	}
	String afterColon = payload.substring(colonPos + 1);
	afterColon.trim();
	if (afterColon.startsWith("true")) {
		return true;
	}
	if (afterColon.startsWith("false")) {
		return false;
	}
	return fallback;
}
}  // namespace

void Web_Site::begin() {
	Serial.println();
	Serial.print("Connecting to WiFi");

	WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

	unsigned long startAttempt = millis();
	while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 30000) {
		delay(500);
		Serial.print(".");
	}

	if (WiFi.status() != WL_CONNECTED) {
		Serial.println("\nWiFi connection timed out!");
		return;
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

	if (millis() - lastSend < SEND_INTERVAL_MS) {
		return;
	}
	lastSend = millis();

	if (WiFi.status() != WL_CONNECTED) {
		Serial.println("WiFi disconnected");
		return;
	}

	float temperature = 99.0/*dht_sensor.read_temperature()*/;
	float humidity = 99.0/*dht_sensor.read_humidity()*/;

	if (isnan(temperature) || isnan(humidity)) {
		Serial.println("DHT read failed (NaN); skipping POST");
		return;
	}

	String timestamp = get_real_time();
	String json = "{";
	json += "\"temperature\":" + String(temperature, 2) + ",";
	json += "\"humidity\":" + String(humidity, 2);
	if (timestamp.length() > 0) {
		json += ",\"recorded_at\":\"" + timestamp + "\"";
	}
	json += "}";

	WiFiClientSecure client;
	client.setInsecure();

	HTTPClient http;
	String endpoint = String(SUPABASE_URL) + "/rest/v1/sensor_data";

	if (!http.begin(client, endpoint)) {
		Serial.println("HTTP begin failed for sensor_data");
		return;
	}

	configureSupabaseHeaders(http, true);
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

void Web_Site::set_light_and_disarm_door(bool light_on, bool arm_on_door_open) {
	if (WiFi.status() != WL_CONNECTED) {
		Serial.println("WiFi disconnected (PATCH skipped)");
		return;
	}

	WiFiClientSecure client;
	client.setInsecure();

	HTTPClient http;
	String endpoint = String(SUPABASE_URL) + "/rest/v1/light_control?id=eq.1";

	String body = "{\"light_on\":";
	body += (light_on ? "true" : "false");
	body += ",\"arm_on_door_open\":";
	body += (arm_on_door_open ? "true" : "false");
	body += "}";

	if (!http.begin(client, endpoint)) {
		Serial.println("HTTP begin failed for light_control PATCH");
		return;
	}

	configureSupabaseHeaders(http, true);
	int httpCode = http.PATCH(body);
	Serial.print("Light control PATCH status: ");
	Serial.println(httpCode);

	if (httpCode <= 0) {
		Serial.print("PATCH failed: ");
		Serial.println(http.errorToString(httpCode));
	}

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

	if (millis() - lastPoll < POLL_INTERVAL_MS) {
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
	String endpoint = String(SUPABASE_URL) + "/rest/v1/light_control?id=eq.1&select=light_on,arm_on_door_open";

	if (!http.begin(client, endpoint)) {
		Serial.println("HTTP begin failed for light_control GET");
		return;
	}

	configureSupabaseHeaders(http, false);
	int httpCode = http.GET();

	if (httpCode == HTTP_CODE_OK) {
		String payload = http.getString();
		bool desiredLightOn = extractJsonBool(payload, "light_on", lastLightState);
		armedForDoorOpen = extractJsonBool(payload, "arm_on_door_open", armedForDoorOpen);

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
