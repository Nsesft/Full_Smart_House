#pragma once
#include <Arduino.h>
#include <ESP32Servo.h>

class Servo_Motor {
        private:
                Servo servo_motor;

                int8_t Servo_Motor_Signal_Pin;

        public:
                Servo_Motor(const uint8_t servo_motor_signal_pin);
	
                void begin();

                void rotate_from_to(const uint8_t from_angle, const uint8_t to_angle);
};
