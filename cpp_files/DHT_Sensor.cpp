#include <Arduino.h>
#include <DHT.h>
#include "DHT_Sensor.h"

DHT dht_device(33, DHT11);

void DHT_Sensor::begin() {
    	dht_device.begin();
}

float DHT_Sensor::read_temperature() {
    	float temperature = dht_device.readTemperature();

    	if (isnan(temperature)) {
    	    return temperature;
    	}

    	return temperature;
}

float DHT_Sensor::read_humidity() {
    	float humidity = dht_device.readHumidity();

    	if (isnan(humidity)) {
        	return humidity;
    	}

    	return humidity;
}
