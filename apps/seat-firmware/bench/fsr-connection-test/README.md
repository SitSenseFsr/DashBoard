# SitSense FSR 연결 테스트

ESP32 + CD74HC4067 멀티플렉서 1개로 FSR 16개(C0~C15)가 제대로 연결됐는지 PC 화면으로 확인하는 시험 도구입니다.
ESP32는 약 50ms마다 16개 ADC 값을 USB 시리얼로 전송하고, PC 모니터는 값과 그래프를 표시합니다.
측정값은 0~4095의 ADC 원시값이며, 보정된 무게(kg)나 압력(Pa)이 아닙니다.
**센서 측정값은 파일로 저장하지 않습니다.** 그래프용 최근 200개 프레임만 메모리에 유지합니다.

## 파일 구성

```text
monitor/monitor.py             PC 시리얼 수신 및 로컬 HTTP 서버
monitor/monitor.html           16개 채널 실시간 화면
requirements.txt              Python 의존성
start_monitor.cmd             Windows 실행 파일
```

## 1. 배선과 펌웨어 업로드

배선, 측정 방식, 시리얼 형식, 업로드 방법은 [seat-firmware README](../../README.md)에 있습니다.
ESP32 펌웨어는 `apps/seat-firmware/src/main.cpp`이고, `apps/seat-firmware` 폴더에서 `pio run -t upload`로 올립니다.
업로드한 뒤 `pio device monitor`로 아래 형식의 값이 들어오는지 먼저 확인할 수 있습니다.

```text
C0:0,C1:100,C2:200,...,C15:1500
```

## 2. PC 모니터 실행

Python **3.10 이상**을 사용합니다. 저장소에서 이 README가 있는 폴더로 이동한 뒤 실행합니다.

### Windows

PowerShell 또는 명령 프롬프트에서 처음 한 번 설치합니다.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

이후 `start_monitor.cmd`를 실행합니다. 가상 환경의 Python을 우선 사용하며, 개인 PC의 절대 경로는 필요하지 않습니다.

```powershell
.\start_monitor.cmd
```

기본 주소는 <http://127.0.0.1:8765/>입니다. CP210x(VID 10C4 / PID EA60) 보드를 자동으로 찾습니다.
다른 USB 변환 칩을 사용하는 보드, 여러 보드를 연결한 경우에는 포트를 직접 지정합니다.

```powershell
.\start_monitor.cmd --port COM5
```

### macOS / Linux

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python monitor/monitor.py --open
```

포트를 직접 지정할 수도 있습니다. `/dev/ttyUSB0`는 예시이므로 실제 장치명으로 바꿉니다.

```bash
.venv/bin/python monitor/monitor.py --port /dev/ttyUSB0 --open
```

### 실행 옵션

```text
--port COM5        시리얼 포트 직접 지정 (생략 시 CP210x 자동 탐색)
--http-port 8766   로컬 웹 포트 변경 (기본 8765)
--paused           PC 수신을 중지한 상태로 실행
--open             기본 브라우저에서 모니터 열기
--help             사용법 표시
```

예를 들어 기본 웹 포트가 이미 사용 중이면 다음과 같이 실행합니다.

```powershell
.\start_monitor.cmd --port COM5 --http-port 8766
```

서버는 해당 PC의 루프백 주소(127.0.0.1)에만 연결됩니다.

## 3. 연결 테스트와 종료

1. C0부터 C15까지 하나씩 눌렀다가 손을 뗍니다.
2. 해당 채널 값이 증가하고, 손을 떼면 감소하는지 확인합니다.
3. 다른 센서를 누르지 않았을 때 해당 채널만 반응하는지도 확인합니다.
4. **그래프 초기화**는 화면의 최근 값과 최솟값/최댓값을 초기화합니다.
5. **연결 해제**는 PC의 시리얼 수신을 중지합니다. 다시 연결하면 재개합니다.
6. 프로그램을 완전히 종료하려면 실행 콘솔에서 **Ctrl+C**를 누릅니다. 브라우저 창만 닫으면 서버는 계속 실행됩니다.

파일 저장 기능은 없으며, 측정 데이터와 빌드 결과물은 저장소에 포함하지 않습니다.
센서 수를 변경할 때는 펌웨어(`apps/seat-firmware/src/main.cpp`), `monitor.py`, `monitor.html`의 채널 수 및 표시 색상 목록을 함께 수정해야 합니다.

## 문제 해결

- **COM 포트가 보이지 않음:** 데이터 케이블, USB 포트, 해당 보드의 USB-UART 드라이버를 확인합니다.
- **포트를 열 수 없음:** `pio device monitor`, Arduino IDE 시리얼 모니터 등 같은 포트를 사용하는 프로그램을 닫습니다.
- **자동 탐색 실패:** `--port`로 실제 COM 포트를 지정합니다.
- **데이터 없음:** 펌웨어와 PC의 시리얼 속도(115200), C0~C15 전송 형식이 일치하는지 확인합니다.
- **특정 채널이 계속 0:** 해당 FSR의 분압 회로, Cn 배선, 공통 GND를 확인합니다.
- **강하게 누르면 4095에서 멈춤:** ADC 상한에 도달한 상태일 수 있습니다. 이 값은 센서의 물리적 허용 하중을 의미하지 않습니다.
