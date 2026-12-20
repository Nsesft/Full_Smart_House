#pragma once

#include <Arduino.h>
#include "DHT_Sensor.h"

class IR_Remote_Control;

class Web_Site {
	public:
		void begin();
		void send_data(DHT_Sensor& dht_sensor);
		void sync_light_control(IR_Remote_Control& remote_control, bool door_opened_event);
		String get_real_time();

	private:
		void set_light_and_disarm_door(bool light_on, bool arm_on_door_open);
};
