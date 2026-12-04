/*
    ECE 341 Final Project - Stepper controller for accelerometer test device
    Nolan Kessler
    kesslnol@oregonstate.edu
    Nov. 2026
*/

#include <Arduino.h>

//Stepper pins and config info
#define N_STEPS 1600
#define DIR_PIN 4
#define STEP_PIN 5
#define SLEEP_PIN 6
#define RESET_PIN 7
#define M0_PIN 10
#define M1_PIN 9
#define M2_PIN 8

#define ACCEL_RPM_SEC 50.0f
#define ACCEL_RPM_CALL 10.0f

#define MAX_RPM 300.0f
#define MIN_RPM 0.0f

//Serial Config
#define SERIAL_BAUD 9600
#define SER_BUF_SZ 1024
#define SER_PRINT_PERIOD_MS 500

char serialBuffer[SER_BUF_SZ] = {0};
int  sbOffset;

unsigned long serialPrintTime = 0;

float motorRate = 0.0f;

float targetRate = 0.0f;
uint16_t updateTime = 0;

void timerSei() {
    TIMSK1 = 0b00000110; // Enable compare A and B interrupt
}

void timerCli() {
    TIMSK1 = 0b00000000; // Enable compare A and B interrupt
}

// x8 prescaler - count period 0.5us
inline void setStepPeriod(uint16_t periodus) {
    delay(1000);
    uint16_t timerpd = periodus << 1;
    cli();
    OCR1A = timerpd;
    sei();
}

void setMotorTargetSpeed(float targetRpm) {
    targetRate = targetRpm;
    updateTime = micros();
}

void setMotorRate(float rpm) {
    //TODO Overflow Checking, Direction Reversing
    motorRate = rpm;
    if (rpm == 0) {
        timerCli();
    }
    else {
        setStepPeriod(1e6f / (rpm * (float)N_STEPS / 60.0));
        timerSei();
    }
}

void handleAccelFixedRate() {
    float speed = motorRate;
    if (motorRate < targetRate) {
        speed += ACCEL_RPM_CALL;
        if (speed > targetRate) {
            speed = targetRate;
        }
        setMotorRate(speed);
    }
    //Handle deceleration
    else if (speed > targetRate) {
        speed -= ACCEL_RPM_CALL;
        if (speed < targetRate) {
            speed = targetRate;
        }
        setMotorRate(speed);
    }
}

void handleAccel() {
    float speed = motorRate;
    uint16_t dt = micros() - updateTime;
    updateTime += dt;

    //Handle acceleration
    if (speed < targetRate) {
        speed += ACCEL_RPM_SEC * (float)dt * 1e-6f;
        if (speed > targetRate) {
            speed = targetRate;
        }
        setMotorRate(speed);
    }
    //Handle deceleration
    else if (speed > targetRate) {
        speed -= ACCEL_RPM_SEC * (float)dt * 1e-6f;
        if (speed < targetRate) {
            speed = targetRate;
        }
        setMotorRate(speed);
    }
}

//Get current motor speed(in rpm)
float getMotorSpeed() {
    //return stepsToRpm(motor.speed());
    return motorRate;
}

//Configure motor handler timer interrupt
ISR (TIMER1_COMPA_vect) {
    //set step pin
    digitalWrite(STEP_PIN, HIGH);
}

//Configure motor handler timer interrupt
ISR (TIMER1_COMPB_vect) {
    //clear step pin
    digitalWrite(STEP_PIN, LOW);
}

void setup() {

    pinMode(SLEEP_PIN, OUTPUT);
    pinMode(RESET_PIN, OUTPUT);
    digitalWrite(SLEEP_PIN, HIGH);
    digitalWrite(RESET_PIN, HIGH);

    pinMode(STEP_PIN, OUTPUT);
    pinMode(DIR_PIN, OUTPUT);
    digitalWrite(STEP_PIN, LOW);
    digitalWrite(DIR_PIN, LOW);

    pinMode(M0_PIN, OUTPUT);
    pinMode(M1_PIN, OUTPUT);
    pinMode(M2_PIN, OUTPUT);
    digitalWrite(M2_PIN, LOW);
    digitalWrite(M1_PIN, HIGH);
    digitalWrite(M0_PIN, HIGH);

    // Enable timer counter 1 for motor control
    // CTC mode, with reset on OCR1A
    noInterrupts();
    TCCR1A = 0b00000000; // Set timer control registers
    TCCR1B = 0b00001010;
    TCCR1C = 0b00000000;
    OCR1A  = 0;       // Initialize motor to stopped
    OCR1B  = 4;
    timerCli();
    interrupts();

    Serial.begin(SERIAL_BAUD);
    Serial.setTimeout(1);
}

void loop() {

    // Print current RPM over serial
    unsigned long time = millis();
    if (time - serialPrintTime >= SER_PRINT_PERIOD_MS) {
        Serial.println((String)getMotorSpeed());
        serialPrintTime = time;
        handleAccelFixedRate();
    }

    // Check for new rpm commands being sent over serial
    while (Serial.available()) {
        char byte = Serial.read();

        // If a newline is received, message is terminated
        if (byte == '\n') {
            // Attempt to convert string to float
            serialBuffer[sbOffset] = '\0';
            float newRpm = atof(serialBuffer);

            // Set motor to new rpm if in range, zero otherwise
            if (newRpm <= MAX_RPM && newRpm >= MIN_RPM) {
                setMotorTargetSpeed(newRpm);
            }
            else {
                setMotorRate(0);
            }

            sbOffset = 0;
            continue;
        }

        // Otherwise append byte to buffer if buffer is not full
        if (sbOffset < SER_BUF_SZ - 1) { // -1 -> Leave room for null terminator in buffer
            serialBuffer[sbOffset] = byte;
            sbOffset ++;
        }
    }

}
