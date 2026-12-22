#include "Web_Site.h"
#include "IR_Remote_Control.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

constexpr char* ssid = "Ziggo4754005";
constexpr char* password = "xk8tzu6upfpxaDja";
//constexpr char* ssid = "WiFi-2.4-2665";
//constexpr char* password = "FC4BCE6BAF";

const char* serverURL = "https://rftleajtbfjouemmqozb.supabase.co/rest/v1/";
const char* supabaseKey = "sb_publishable_jbp0lP1iz7nh50Qmct9npQ_BY47aj6l";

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

		float temperature = /*dht_sensor.read_temperature()*/99.0;
		float humidity = /*dht_sensor.read_humidity()*/99.0;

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
