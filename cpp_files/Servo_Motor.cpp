#include "Servo_Motor.h"

Servo_Motor::Servo_Motor(const uint8_t servo_motor_signal_pin) {
	Servo_Motor_Signal_Pin = servo_motor_signal_pin;
}

void Servo_Motor::begin() {	
	servo_motor.attach(Servo_Motor_Signal_Pin);
}

void Servo_Motor::rotate_from_to(const uint8_t from_angle, const uint8_t to_angle) {
	if (to_angle > from_angle) {
		for (uint8_t angle = from_angle; angle <= to_angle; angle += 1) {
			servo_motor.write(angle);
			delay(15);
    		}
	}
	
	else {
		for (uint8_t angle = from_angle; angle > to_angle; angle -= 1) {
                        servo_motor.write(angle);
                        delay(15);
                }	
		Serial.println("END\n");
	}

}

