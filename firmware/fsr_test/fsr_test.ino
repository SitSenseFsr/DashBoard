#include <Arduino.h>

constexpr uint8_t MUX_SIG = 34;
constexpr uint8_t CHANNEL_COUNT = 16;
constexpr uint8_t MUX_SELECT[4] = {18, 19, 21, 22}; // S0, S1, S2, S3

uint16_t readMux(uint8_t channel) {
  for (uint8_t bit = 0; bit < 4; ++bit) {
    digitalWrite(MUX_SELECT[bit], (channel >> bit) & 1U);
  }
  delayMicroseconds(1000);
  analogRead(MUX_SIG); // Discard the first ADC sample after switching.
  delayMicroseconds(100);
  uint32_t sum = 0;
  for (uint8_t i = 0; i < 16; ++i) {
    sum += analogRead(MUX_SIG);
    delayMicroseconds(50);
  }
  return sum / 16;
}

void setup() {
  Serial.begin(115200);
  for (uint8_t pin : MUX_SELECT) {
    digitalWrite(pin, LOW);
    pinMode(pin, OUTPUT);
  }
  pinMode(MUX_SIG, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(MUX_SIG, ADC_11db);
}

void loop() {
  const uint32_t started = millis();
  uint16_t values[CHANNEL_COUNT];
  for (uint8_t channel = 0; channel < CHANNEL_COUNT; ++channel) {
    values[channel] = readMux(channel);
  }
  for (uint8_t channel = 0; channel < CHANNEL_COUNT; ++channel) {
    if (channel) Serial.print(',');
    Serial.print('C');
    Serial.print(channel);
    Serial.print(':');
    Serial.print(values[channel]);
  }
  Serial.println();
  const uint32_t elapsed = millis() - started;
  if (elapsed < 50) delay(50 - elapsed);
}
