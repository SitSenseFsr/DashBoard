<div align="center">

<img src="assets/logo.png" width="440" alt="SitSense 로고. 모서리를 깎은 금속판에 청록 회로선으로 S를 새긴 마크와 SITSENSE 글자">

[English](README.en.md) · **한국어**

좌판과 등받이의 FSR 압력센서로 착석 자세 7가지를 가리고,<br>
바르지 않은 자세가 오래 이어지면 웹 대시보드로 알린다.

![ESP32](https://img.shields.io/badge/ESP32-PlatformIO-E7352C?logo=espressif&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-SQLite-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-Three.js-000000?logo=nextdotjs&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-PyTorch-F7931E?logo=scikitlearn&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-3b82f6)

<img src="assets/dashboard-live.gif" width="840" alt="대시보드 실시간 화면. 센서 값이 바뀌면 3D 아바타가 기울고 지금 자세 카드의 문구가 바뀐다">

<sub>대시보드 실시간 화면. 좌판 센서 값(오른쪽 아래)이 바뀌면 3D 아바타가 따라 기울고 "지금 자세" 카드가 고칠 방법을 알려 준다.<br>
서버의 샘플 착석자(<code>--source mock</code>, 좌판 13개 배치)로 찍은 화면이다.</sub>

</div>

## 한눈에 보기

| 센서 | 자세 | 참가자 | 최고 정확도 |
| :---: | :---: | :---: | :---: |
| **17개**<br><sub>좌판 13 · 등받이 4</sub> | **7가지**<br><sub>바른 자세 + 이탈 6</sub> | **10명**<br><sub>학습 8 · 시험 2</sub> | **94.6%**<br><sub>Random Forest, 처음 보는 2명</sub> |

- **센서에서 화면까지 한 줄로 이어진다.** ESP32가 FSR 값을 20Hz로 보내면 서버가 1초마다 자세를 판단하고, 대시보드가 3D 아바타와 압력 지도로 바로 그린다.
- **사람마다 다른 체형을 기준 자세로 맞춘다.** 앉고 처음 몇 초의 바른 자세를 기준으로 삼아, 그 사람의 평소 압력에서 얼마나 벗어났는지로 판단한다. 기준을 재지 않은 사람은 학습 참가자들의 표준 기준 자세를 쓴다.
- **모델을 대시보드에서 바꿔 끼운다.** Random Forest, SVM, Decision Tree, 히트맵 CNN을 같은 2명으로 시험한 결과를 나란히 보고 실시간 판단 모델을 고른다.

## 의자

<p align="center">
  <img src="assets/chair-seat-back.jpg" width="560" alt="센서를 붙인 의자 전체. 등받이 흰 폼에 FSR 4개가 2×2로, 좌판 흰 폼에 FSR 13개가 붙어 있고 선이 의자 옆으로 내려간다">
  <br>
  <sub><b>센서를 붙인 의자.</b> 등받이에 FSR 4개(2×2), 좌판에 13개를 붙였다. 선은 의자 옆으로 내려와 측정 회로로 간다.</sub>
</p>

<table>
  <tr>
    <td width="25%"><img src="assets/chair-dashboard-live.jpg" alt="센서를 깐 의자에 다리를 꼬고 앉은 사람과, 책상 위 노트북의 대시보드에서 같은 자세로 다리를 꼰 3D 아바타"></td>
    <td width="25%"><img src="assets/seat13-sensors.jpg" alt="의자 좌판 위 흰 폼에 붙인 정사각형 FSR 센서 13개. 뒤쪽에 3개, 왼쪽과 오른쪽에 4개씩, 가운데에 2개가 있다"></td>
    <td width="25%"><img src="assets/back4-sensors.jpg" alt="등받이 흰 폼에 붙인 정사각형 FSR 센서 4개. 위아래 두 줄, 좌우 두 개씩이고 선은 양옆으로 나간다"></td>
    <td width="25%"><img src="assets/breadboard-wiring.jpg" alt="브레드보드 배선을 가까이에서 본 모습. ESP32 보드와 MUX 모듈, 풀다운 저항, 센서로 가는 점퍼선이 보인다"></td>
  </tr>
  <tr>
    <td valign="top"><b>실제로 앉아 본 모습</b><br><sub>다리를 꼬면 아바타도 따라 꼬고 "지금 자세" 카드가 알린다.</sub></td>
    <td valign="top"><b>좌판 FSR 13개</b><br><sub>앞에서 내려다본 모습, 위가 등받이 쪽. 배치는 <a href="apps/posture-server/README.md"><code>posture-server</code></a></sub></td>
    <td valign="top"><b>등받이 FSR 4개</b><br><sub>2×2로 붙였다. 위가 어깨 쪽이다. 자리는 <a href="apps/seat-firmware/README.md"><code>seat-firmware</code></a></sub></td>
    <td valign="top"><b>ESP32 + MUX 2개</b><br><sub>센서마다 분압 저항, CD74HC4067로 채널을 돌려 읽는다. 회로는 <a href="apps/seat-firmware/README.md"><code>seat-firmware</code></a></sub></td>
  </tr>
</table>

<details>
<summary>FSR 센서 첫 시험 영상(2026-11-03)</summary>
<br>
<img src="assets/fsr-sensor-test.gif" width="300" alt="브레드보드에 연결한 FSR 센서를 손가락으로 누르자 노트북 터미널의 측정값이 바뀌는 모습">

센서를 손가락으로 누르면 노트북 터미널의 측정값이 바뀐다.
</details>

## 가리는 자세

| 코드 | 자세 | 압력에서 보이는 것 |
| --- | --- | --- |
| `P0` | 바른 자세 | 기준 자세와 비슷한 고른 압력 |
| `P1` | 앞으로 숙이기 | 무게가 좌판 앞쪽으로 |
| `P2` | 뒤로 기대기 | 무게가 좌판 뒤쪽으로, 등받이가 눌림 |
| `P3` · `P4` | 왼쪽 · 오른쪽으로 기울기 | 한쪽 엉덩이에 무게가 실림 |
| `XR` · `XL` | 오른다리 · 왼다리 꼬기 | 좌우 허벅지 쪽 압력이 어긋남 |

이탈 자세가 설정한 시간(기본 30초) 넘게 이어지면 알림이 한 번 켜지고, 바른 자세로 돌아오거나 자리를 비우면 꺼진다.

## 동작 방식

<p align="center">
  <img src="assets/pipeline.png" width="100%" alt="SitSense 동작 구조도. 위 줄은 1초마다 도는 실시간 추론이다. (a) 등받이 FSR 4개와 좌판 FSR 13개, (b) MUX 2개와 ESP32가 약 20Hz로 측정, (c) 앉고 처음 3초의 기준 x_ref와 지금 값 x로 변화 d를 만듦, (d) Random Forest 등 모델이 7가지 자세 중 하나를 고르고 최근 5번 다수결로 확정, (e) 대시보드에 그리고 이탈이 30초 넘게 이어지면 알림. 아래 줄은 오프라인 학습이다. 녹화, 데이터 증강, 학습, 처음 보는 2명으로 시험(94.0%), 모델 폴더를 거쳐 서버로 올라간다">
</p>

<sub><b>그림 1.</b> 위 줄은 1초마다 도는 실시간 추론, 아래 줄은 오프라인 학습이다. (a)와 (c)의 압력은 시험 참가자 한 명이 오른쪽으로 기울었을 때의 실제 녹화 값(자세별 중앙값)이고, (b)의 선은 같은 참가자의 녹화 일부다. (c)의 <code>d</code>는 파란색이 기준보다 덜 눌린 곳, 빨간색이 더 눌린 곳이다. (d)의 다수결 칸은 동작을 보이려는 예시다.</sub>

1. **측정.** ESP32가 MUX 2개로 채널을 돌며 12bit ADC로 FSR 값을 읽어 USB로 보낸다.
2. **판단.** 서버가 1초 동안의 프레임을 모아 착석 여부와 자세를 정하고, 이탈이 이어진 시간을 세어 알림을 켠다. 모든 1초 기록은 SQLite에 남는다.
3. **표시.** 대시보드가 WebSocket으로 받은 값을 3D 아바타, 좌판 압력 지도, 최근 60분 착석 습관으로 그린다.
4. **학습.** 참가자 녹화로 모델을 학습하고 처음 보는 사람으로 시험한 뒤, 서버가 읽는 모델 폴더로 내보낸다.

앱끼리는 그림의 화살표에 있는 공개 인터페이스로만 연결되고 서로의 코드를 import하지 않는다. 자세한 규칙은 [ARCHITECTURE.md](ARCHITECTURE.md)에 있다.

## 모델 성능

8명으로 학습하고, 학습에 넣지 않은 2명(U16·U17)으로 시험한 정확도다. 입력 A는 그 순간 압력만, 입력 C는 기준 자세 대비 변화까지 함께 쓴다. 증강 seed 0~4로 다섯 번 학습한 평균과 표준편차다.

<p align="center">
  <img src="assets/results-accuracy.svg" width="100%" alt="표 1. 처음 보는 2명의 자세 분류 정확도. 좌판 13채널만 쓸 때 입력 A·C는 Random Forest 73.3%·89.7%, SVM 57.3%·67.7%, Decision Tree 56.3%·72.5%, 히트맵 CNN 47.0%·71.5%. 등받이 4개를 더한 17채널에서는 Random Forest 85.6%·94.6%, SVM 77.1%·82.9%, Decision Tree 63.0%·88.1%, 히트맵 CNN 75.3%·94.4%. 17채널·입력 C의 Macro-F1은 Random Forest 93.8, SVM 79.2, Decision Tree 85.5, 히트맵 CNN 93.5">
</p>

<p align="center">
  <img src="assets/results-recall.svg" width="100%" alt="표 2. 입력 C, 네 모델 평균 자세별 재현율. 좌판만에서 좌판+등받이로 바른 자세 93.8→97.1, 앞으로 숙이기 54.3→76.8, 뒤로 기대기 66.7→98.5, 왼쪽 기울기 65.3→85.7, 오른쪽 기울기 63.2→76.0, 오른다리 꼬기 87.5→98.1, 왼다리 꼬기 96.7→97.8, 평균 75.3→90.0">
</p>

- 등받이 4개를 더하면 네 모델 모두 오른다. 뒤로 기대기와 옆으로 기울기를 가장 많이 더 맞히고, 앞으로 숙이기는 여전히 가장 어렵다.
- 서버 기본 모델은 Random Forest다. 입력 C는 seed에 따라 89.3~97.2%다.
- 좌우 대칭, 몸무게·센서 감도, 죽은 센서를 흉내 내는 데이터 증강을 학습에 쓴다.
- 실험별 표와 해석은 [`apps/posture-eval`](apps/posture-eval/README.md)에 있다.

<details>
<summary>표 1을 텍스트로 보기</summary>

| 모델 | 13채널 A | 13채널 C | 17채널 A | 17채널 C | Macro-F1 (17채널 C) |
| --- | :---: | :---: | :---: | :---: | :---: |
| Random Forest | 73.3 ± 2.1 | 89.7 ± 3.3 | 85.6 ± 1.5 | **94.6 ± 3.1** | 93.8 ± 4.1 |
| SVM | 57.3 ± 10.3 | 67.7 ± 6.7 | 77.1 ± 6.9 | 82.9 ± 3.1 | 79.2 ± 3.2 |
| Decision Tree | 56.3 ± 11.1 | 72.5 ± 3.3 | 63.0 ± 9.7 | 88.1 ± 6.0 | 85.5 ± 7.5 |
| 히트맵 CNN | 47.0 ± 3.3 | 71.5 ± 3.0 | 75.3 ± 9.7 | 94.4 ± 2.2 | 93.5 ± 3.2 |

</details>

## 빠르게 실행하기

하드웨어 없이 샘플 착석자로 서버와 대시보드를 띄운다. [uv](https://docs.astral.sh/uv/)와 Node.js가 필요하다.

```bash
# 터미널 1: 서버(http://127.0.0.1:8000)
cd apps/posture-server
uv sync
uv run posture-server serve --source mock --layout seeds/sensor_layout_seat13.json

# 터미널 2: 대시보드(http://localhost:3000)
cd apps/dashboard
npm install
npm run dev
```

http://localhost:3000 을 열면 된다. 실제 의자를 USB로 연결했으면 서버를 `--source mock` 없이 띄운다. 포트 지정, 모델 폴더, 녹화 재생은 각 앱 README의 "실행 방법"에 있다.

## 저장소 구성

| 앱 | 하는 일 | 기술 |
| --- | --- | --- |
| [`apps/seat-firmware`](apps/seat-firmware/README.md) | 센서 측정, 프레임 송신, 진동 모터 제어 | ESP32, PlatformIO |
| [`apps/posture-server`](apps/posture-server/README.md) | 프레임 수신, 착석과 자세 판단, 지속시간과 알림, 저장, API | FastAPI, SQLite |
| [`apps/dashboard`](apps/dashboard/README.md) | 실시간 3D 착석 뷰, 기준 자세 측정, 분류 모델, 설정 화면 | Next.js, Three.js |
| [`apps/posture-eval`](apps/posture-eval/README.md) | 녹화, 데이터 증강, 자세 분류 모델 학습과 평가, 모델 내보내기 | Python, scikit-learn, PyTorch |
| [`apps/pressure-map`](apps/pressure-map/README.md) | 좌판 센서 값을 격자 압력 지도로 보간하는 시각화 실험 | Python, matplotlib |

```
apps/        앱. 폴더 하나가 앱 하나다
docs/        요구사항 명세서와 상세설계서 원문(PDF)
assets/      이 README의 이미지
.github/     기여 안내, PR 양식, CI
```

| 문서 | 내용 |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 폴더 역할, 앱 사이 경계, md 파일 위치 규칙 |
| [AGENTS.md](AGENTS.md) | 이 저장소에서 작업하는 에이전트를 위한 안내 |
| `apps/<앱>/README.md` | 앱의 책임 경계, 공개 인터페이스, 실행 방법, 열린 결정 |
| [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) | 기여 안내 |

## 출처

- **3D 아바타:** [X Bot](https://www.mixamo.com/) by Mixamo(Adobe). three.js 예제 파일 [`Xbot.glb`(r160)](https://github.com/mrdoob/three.js/blob/r160/examples/models/gltf/Xbot.glb)를 그대로 가져와 `apps/dashboard/public/models/xbot.glb`로 쓴다. 자세 움직임은 우리 코드가 뼈를 돌려 만든다.
- **해부학 골격:** [BodyParts3D](https://lifesciencedb.jp/bp3d/), © The Database Center for Life Science(DBCLS), CC BY-SA 2.1 JP. 우리가 메시를 단순화했다.
- 자세한 내용은 [`ATTRIBUTION.md`](apps/dashboard/public/models/ATTRIBUTION.md)에 있다.

## 라이선스

[MIT](LICENSE) © 2026 Team Andante. 참가자 녹화 데이터는 이 저장소에 없고 공개하지 않는다.

MIT는 우리가 만든 코드와 문서에만 적용된다. 대시보드가 쓰는 3D 모델은 각 원작자의 조건을 따른다(출처는 [`apps/dashboard/public/models/ATTRIBUTION.md`](apps/dashboard/public/models/ATTRIBUTION.md)).

| 파일 | 원작자 | 조건 |
| --- | --- | --- |
| `apps/dashboard/public/models/skeleton.glb` | BodyParts3D, © DBCLS | CC BY-SA 2.1 JP. 출처 표기, 고쳐 배포하면 같은 라이선스 |
| `apps/dashboard/public/models/xbot.glb` | Mixamo(Adobe) X Bot, three.js 예제에서 받음 | Adobe 약관. 앱 안에서 쓰는 것은 되지만 원본 파일 단독 재배포는 금지라, 저장소를 공개하기 전에 바꿔야 한다(이슈 #38) |

---

<div align="center">
<sub>Team <b>Andante</b></sub>
</div>
