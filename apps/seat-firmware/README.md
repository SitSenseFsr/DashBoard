# seat-firmware

ESP32-DevKitC-32E 펌웨어. 좌판과 등받이의 FSR 22개를 읽어 프레임으로 보내고, 진동 모터 명령을 받는다.

현재 `src/`는 센서 연결 시험에서 확인한 방식 그대로 MUX 1개로 FSR 16개(C0~C15)를 측정해 보낸다. 등받이 MUX 2와 진동 모터는 아직 없다.

## 책임 경계

이 앱이 하는 일:

- CD74HC4067 MUX 2개의 채널을 순서대로 선택하고 ADC로 측정한다. 좌판 S01~S16은 MUX 1(GPIO34), 등받이 B01~B06은 MUX 2(GPIO35)에 연결한다.
- 22개 값을 프레임 하나로 묶어 USB 시리얼로 보낸다.
- 시리얼로 받은 명령에 따라 진동 모터를 켜고 끈다.

이 앱이 하지 않는 일:

- 정규화, 1초 집계, Baseline 계산, 자세 분류, 알림 판단. 모두 `posture-server`가 맡는다.

## 하드웨어 연결

센서 연결 시험에서 확인한 배선이다. 보드는 ESP32 Dev Module(ESP32-WROOM 계열), MUX는 CD74HC4067이다.

| MUX 1 핀 | ESP32 연결 |
| --- | --- |
| VCC | 3V3 |
| GND | GND |
| EN | GND (LOW일 때 활성화) |
| SIG / COM | GPIO34 |
| S0 | GPIO18 |
| S1 | GPIO19 |
| S2 | GPIO21 |
| S3 | GPIO22 |

각 FSR마다 분압 회로를 구성하고, 측정점을 MUX의 C0~C15에 각각 연결한다.

```text
3V3 -- [4.7kΩ: 선택] -- FSR --+-- MUX Cn
                             |
                            10kΩ
                             |
                            GND
```

- 10kΩ 저항은 각 센서 측정점과 GND 사이에 각각 연결한다.
- 4.7kΩ 직렬 저항은 측정점의 최대 전압을 낮추는 선택 부품이다. 생략하면 강하게 누를 때 ADC 값이 4095 근처에서 포화될 수 있다.
- MUX와 센서 회로는 3.3V를 쓰고, ESP32와 GND를 공유한다.
- USB 케이블은 데이터 통신을 지원해야 한다.

배선이 다르면 `src/main.cpp`의 상수를 실제 연결에 맞춘다.

```cpp
constexpr uint8_t MUX_SIG = 34;
constexpr uint8_t CHANNEL_COUNT = 16;
constexpr uint8_t MUX_SELECT[4] = {18, 19, 21, 22}; // S0, S1, S2, S3
```

## 측정 방식

- ADC 12bit(0~4095), 감쇠 11dB.
- 채널을 전환하면 1ms 기다리고 첫 ADC 샘플을 버린 뒤, 16회 측정한 평균을 그 채널 값으로 쓴다.
- 16채널을 한 번 다 읽으면 프레임 하나를 보낸다. 주기는 약 50ms다.
- 값은 ADC 원시값이다. 무게(kg)나 압력(Pa)으로 보정하지 않는다.

## 공개 인터페이스

이 앱이 시리얼 프로토콜의 소유자다. 프로토콜 명세는 이 README에 둔다.

현재 구현(115200 baud, 한 줄에 프레임 하나):

```text
C0:0,C1:100,C2:200,C3:300,C4:400,C5:500,C6:600,C7:700,C8:800,C9:900,C10:1000,C11:1100,C12:1200,C13:1300,C14:1400,C15:1500
```

`bench/fsr-connection-test/`의 PC 모니터가 이 형식을 읽는다. 형식을 바꾸면 그 모니터의 `monitor.py`도 함께 바꾼다.

목표 형식:

- 송신 프레임: seq, timestamp, S01~S16, B01~B06 순서의 ADC 값. 세부 형식은 아직 정하지 않았다.
- 수신 명령: 진동 시작, 진동 정지. 세부 형식은 아직 정하지 않았다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `platformio.ini` | PlatformIO 빌드 설정. ESP32 Arduino 코어 3.3.12(pioarduino) |
| `src/` | MUX 스캔, ADC 측정, 프레임 송신, 진동 명령 수신 |
| `bench/` | 상세설계서 6.1 하드웨어 시험 절차와 결과 기록 |
| `bench/fsr-connection-test/` | FSR 16채널 연결 시험용 PC 모니터. 사용법은 그 폴더 README에 있다 |
| `bench/fsr-measurement-test/` | FSR 측정 시험용 기록기와 요약 도구. 원시값을 `recordings/`에 저장하며 이 폴더는 커밋하지 않는다 |

## 실행 방법

[PlatformIO](https://platformio.org/)를 쓴다. VS Code의 PlatformIO IDE 확장을 쓰거나 `pip install platformio`로 CLI를 설치한다. 명령은 이 폴더에서 실행한다.

```bash
pio run                  # 빌드
pio run -t upload        # 보드에 업로드 (다른 시리얼 모니터 연결은 먼저 끊는다)
pio device monitor       # 시리얼 출력 확인 (115200 baud)
```

포트를 직접 지정하려면 `--upload-port COM5`(업로드), `--port COM5`(모니터)를 붙인다. 처음 빌드할 때 ESP32 툴체인을 내려받으므로 시간이 걸린다.

ESP32 코어는 연결 시험에서 확인한 3.3.12로 고정했다. PlatformIO 공식 `espressif32` 플랫폼은 Arduino 코어 2.x만 지원하므로 `platformio.ini`에서 pioarduino 플랫폼을 쓴다.

## 열린 결정

- 측정 주기. 요구사항 명세서는 센서당 10Hz 이상, 상세설계서는 20Hz를 목표로 쓴다.
- 프레임 직렬화 형식(텍스트 또는 바이너리)과 체크섬 여부.
- MUX 2의 S0~S3 선택 핀. MUX 1과 공유할지, 따로 둘지.
