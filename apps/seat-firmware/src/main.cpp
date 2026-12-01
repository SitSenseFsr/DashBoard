#include <Arduino.h>

// CD74HC4067 두 개. 선택 핀(S0~S3)과 신호 핀(SIG)을 MUX마다 따로 쓴다.
struct Mux {
  uint8_t sig;
  uint8_t select[4]; // S0, S1, S2, S3
};
constexpr Mux MUXES[] = {
    {34, {18, 19, 21, 22}}, // MUX 1: 좌판, C0~C15
    {35, {23, 25, 26, 27}}, // MUX 2: 등받이, C16~C31
};
constexpr uint8_t MUX_COUNT = sizeof(MUXES) / sizeof(MUXES[0]);
constexpr uint8_t MUX_CHANNELS = 16;
constexpr uint8_t CHANNEL_COUNT = MUX_COUNT * MUX_CHANNELS;
constexpr uint8_t SAMPLES = 16;

// 두 MUX를 같은 채널 번호로 함께 돌리고 번갈아 측정한다. MUX를 하나씩 따로 읽으면 프레임 주기가 두 배가 된다.
void readChannel(uint8_t channel, uint16_t* out) {
  for (const Mux& mux : MUXES) {
    for (uint8_t bit = 0; bit < 4; ++bit) {
      digitalWrite(mux.select[bit], (channel >> bit) & 1U);
    }
  }
  delayMicroseconds(1000);
  for (const Mux& mux : MUXES) {
    analogRead(mux.sig); // Discard the first ADC sample after switching.
  }
  delayMicroseconds(100);
  uint32_t sum[MUX_COUNT] = {};
  for (uint8_t i = 0; i < SAMPLES; ++i) {
    for (uint8_t m = 0; m < MUX_COUNT; ++m) {
      sum[m] += analogRead(MUXES[m].sig);
    }
  }
  for (uint8_t m = 0; m < MUX_COUNT; ++m) {
    out[m * MUX_CHANNELS + channel] = sum[m] / SAMPLES;
  }
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  for (const Mux& mux : MUXES) {
    for (uint8_t pin : mux.select) {
      digitalWrite(pin, LOW);
      pinMode(pin, OUTPUT);
    }
    pinMode(mux.sig, INPUT);
    analogSetPinAttenuation(mux.sig, ADC_11db);
  }
}

void loop() {
  const uint32_t started = millis();
  uint16_t values[CHANNEL_COUNT];
  for (uint8_t channel = 0; channel < MUX_CHANNELS; ++channel) {
    readChannel(channel, values);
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
