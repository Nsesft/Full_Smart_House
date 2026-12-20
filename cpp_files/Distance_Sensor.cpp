#include <Arduino.h>
#include "Distance_Sensor.h"

constexpr uint8_t echo_pin = 22;
constexpr uint8_t trig_pin = 23;

void Distance_Sensor::begin() {
    	pinMode(echo_pin, INPUT);
    	pinMode(trig_pin, OUTPUT);
}

float Distance_Sensor::read_distance() {
    	digitalWrite(trig_pin, LOW);
    	delayMicroseconds(2);

    	digitalWrite(trig_pin, HIGH);
    	delayMicroseconds(10);
    	digitalWrite(trig_pin, LOW);
	
	unsigned long duration = pulseIn(echo_pin, HIGH, 30000UL);

	if (duration == 0) {
        	return NAN;
    	}

    	return 0.017f * duration;
}
