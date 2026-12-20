#include <IR_Remote_Control.h>

void IR_Remote_Control::begin() {
	servo_motor_to_off.begin();
	servo_motor_to_on.begin();
	
	irController.begin();
}

void IR_Remote_Control::turn_on() {
    	servo_motor_to_on.rotate_from_to(0, 40);
    	delay(100);
    	servo_motor_to_on.rotate_from_to(40, 0);
}

void IR_Remote_Control::turn_off() {
    	servo_motor_to_off.rotate_from_to(0, 40);
    	delay(100);
    	servo_motor_to_off.rotate_from_to(40, 0);
}

void IR_Remote_Control::remote_control_actions() {
	static Key17 lastKey = Key17::NONE;
	
	Key17 key = irController.getKey();

	if (key == Key17::NONE) {
		lastKey = Key17::NONE;
		return;
	}

	if (key == lastKey) {
		return;
	}
	
	lastKey = key;

	switch (key) {
		case static_cast<Key17>(82):
			turn_off();
			break;

		case static_cast<Key17>(22):
			turn_on();
			break;

		default:
			break;
	}
}
