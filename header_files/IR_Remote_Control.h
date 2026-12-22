#pragma once
#include <Arduino.h>
#include <DIYables_IRcontroller.h>
#include <Servo_Motor.h>

class IR_Remote_Control {
        private:
                static constexpr uint8_t IR_Receiver_Pin = 32;

                Servo_Motor servo_motor_to_off;
                Servo_Motor servo_motor_to_on;

                DIYables_IRcontroller_17 irController;

        public:
		IR_Remote_Control()
               :servo_motor_to_off(26),
                servo_motor_to_on(25),

		irController(IR_Receiver_Pin, 200) {}

                void begin();

                void remote_control_actions();
		
		void turn_on();
    		void turn_off();			
};
