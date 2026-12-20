#include <Arduino.h>
#include <DHT_Sensor.h>
#include <Distance_Sensor.h>
#include <Web_Site.h>
#include <IR_Remote_Control.h>

IR_Remote_Control remote_control;
Distance_Sensor distance_sensor;
Web_Site web_site;
DHT_Sensor dht_sensor;

bool door_is_open;

void setup() {
    	Serial.begin(115200);
	web_site.begin();
	dht_sensor.begin();
        distance_sensor.begin();
	remote_control.begin();
}

void loop() {
	if (distance_sensor.read_distance() <=20) {
		door_is_open = true;
	}
	
	else {
		door_is_open = false;
	}
		


	web_site.send_data(dht_sensor);	
	web_site.sync_light_control(remote_control, door_is_open);
	
	remote_control.remote_control_actions();

	//Serial.println(web_site.get_real_time());
}
