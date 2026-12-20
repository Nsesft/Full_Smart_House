#pragma once

class DHT_Sensor {
public:
	void begin();
	float read_temperature();
    	float read_humidity();
};
