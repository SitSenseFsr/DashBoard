<div align="center">

<img src="assets/logo_en.png" width="440" alt="SitSense logo: a bevelled metal plate engraved with a teal circuit-line S, next to the word SITSENSE">

**English** · [한국어](README.md)

Seventeen FSR pressure sensors in the seat and backrest tell seven sitting postures apart,<br>
and the web dashboard alerts you when a bad posture lasts too long.

![ESP32](https://img.shields.io/badge/ESP32-PlatformIO-E7352C?logo=espressif&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-SQLite-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-Three.js-000000?logo=nextdotjs&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-PyTorch-F7931E?logo=scikitlearn&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-3b82f6)

<img src="assets/dashboard-live.gif" width="840" alt="Live dashboard. As the sensor values change, the 3D avatar leans and the current-posture card updates">

<sub>Live dashboard (UI in Korean). When the seat sensor values (bottom right) change, the 3D avatar leans with them and the "current posture" card says how to fix it.<br>
Recorded with the server's sample sitter (<code>--source mock</code>, 13-sensor seat layout), not real sensor values.</sub>

</div>

## At a glance

| Sensors | Postures | Participants | Best accuracy |
| :---: | :---: | :---: | :---: |
| **17**<br><sub>seat 13 · backrest 4</sub> | **7**<br><sub>upright + 6 deviations</sub> | **10**<br><sub>8 train · 2 test</sub> | **94.6%**<br><sub>Random Forest, 2 unseen people</sub> |

- **One line from sensor to screen.** The ESP32 streams FSR readings at 20 Hz, the server decides the posture every second, and the dashboard draws it right away as a 3D avatar and a pressure map.
- **A personal baseline absorbs body differences.** The first seconds of upright sitting become the baseline, and the posture is judged by how far the pressure moves away from that person's own normal. People without a baseline get a standard baseline built from the training participants.
- **Models are swappable from the dashboard.** Random Forest, SVM, Decision Tree and a heat-map CNN, all tested on the same two unseen people, are listed side by side; pick the one that runs live.

## The chair

<p align="center">
  <img src="assets/chair-seat-back.jpg" width="560" alt="The whole sensor chair: four FSRs in a 2×2 grid on white foam on the backrest, thirteen FSRs on white foam on the seat, with wires running down the side">
  <br>
  <sub><b>The sensor chair.</b> Four FSRs on the backrest (2×2) and thirteen on the seat. The wires run down the side of the chair to the measurement circuit.</sub>
</p>

<table>
  <tr>
    <td width="25%"><img src="assets/chair-dashboard-live.jpg" alt="A person sitting cross-legged on the sensor chair, and on the laptop dashboard the 3D avatar crossing its legs the same way"></td>
    <td width="25%"><img src="assets/seat13-sensors.jpg" alt="Thirteen square FSR sensors on white foam on the seat: three at the back, four on each side and two in the middle"></td>
    <td width="25%"><img src="assets/back4-sensors.jpg" alt="Four square FSR sensors on white foam on the backrest, two rows of two, wires leaving to both sides"></td>
    <td width="25%"><img src="assets/breadboard-wiring.jpg" alt="Close-up of the breadboard: ESP32 board, MUX modules, divider resistors and jumper wires to the sensors"></td>
  </tr>
  <tr>
    <td valign="top"><b>Sitting on it</b><br><sub>Cross your legs and the avatar does too; the "current posture" card calls it out.</sub></td>
    <td valign="top"><b>13 seat FSRs</b><br><sub>Seen from the front, backrest at the top. Layout in <a href="apps/posture-server/README.md"><code>posture-server</code></a></sub></td>
    <td valign="top"><b>4 backrest FSRs</b><br><sub>2×2, top row near the shoulders. Positions in <a href="apps/seat-firmware/README.md"><code>seat-firmware</code></a></sub></td>
    <td valign="top"><b>ESP32 + 2 MUX</b><br><sub>A divider per sensor; a CD74HC4067 steps through the channels. Circuit in <a href="apps/seat-firmware/README.md"><code>seat-firmware</code></a></sub></td>
  </tr>
</table>

<details>
<summary>First FSR test video (2026-11-03)</summary>
<br>
<img src="assets/fsr-sensor-test.gif" width="300" alt="Pressing an FSR on a breadboard with a finger changes the reading in the laptop terminal">

Pressing the sensor with a finger changes the reading in the laptop terminal.
</details>

## Postures

| Code | Posture | What the pressure shows |
| --- | --- | --- |
| `P0` | Upright | Even pressure, close to the baseline |
| `P1` | Leaning forward | Weight moves to the front of the seat |
| `P2` | Leaning back | Weight moves to the back of the seat; the backrest is pressed |
| `P3` · `P4` | Leaning left · right | Weight shifts onto one side |
| `XR` · `XL` | Right · left leg crossed | Left and right thigh pressure become uneven |

When a deviation lasts longer than the configured time (30 s by default) the alert turns on once, and it turns off when you sit upright again or leave the chair.

## How it works

<p align="center">
  <img src="assets/pipeline_en.png" width="100%" alt="SitSense pipeline. Top row, online inference every second: (a) 4 backrest and 13 seat FSRs, (b) 2 MUX and an ESP32 sampling at about 20 Hz, (c) baseline x_ref from the first 3 seconds seated and current value x give the change d, (d) a model such as Random Forest picks one of 7 postures and a majority of the last 5 confirms it, (e) the dashboard draws it and alerts when a deviation lasts over 30 seconds. Bottom row, offline training: recording, data augmentation, training, testing on 2 unseen people (94.0%), and a model folder that is deployed to the server">
</p>

<sub><b>Figure 1.</b> Top: online inference, every second. Bottom: offline training. The pressures in (a) and (c) are real recordings (per-posture medians) of one test participant leaning right, and the traces in (b) are part of the same recording. In (c), blue in <code>d</code> means less load than the baseline and red means more. The majority-vote boxes in (d) are an illustration.</sub>

1. **Sense.** The ESP32 steps through the channels of two MUXes, reads each FSR with its 12-bit ADC and sends frames over USB.
2. **Decide.** The server gathers one second of frames, decides whether someone is seated and which posture it is, and times how long a deviation lasts to raise the alert. Every second is stored in SQLite.
3. **Show.** The dashboard receives the values over WebSocket and draws the 3D avatar, the seat pressure map and the last 60 minutes of sitting habits.
4. **Learn.** Models are trained on participant recordings, tested on people they have never seen, and exported as a model folder the server loads.

The apps talk only through the public interfaces shown by the arrows and never import each other's code. See [ARCHITECTURE.md](ARCHITECTURE.md) (Korean) for the rules.

## Results

Trained on 8 people and tested on 2 people left out of training (U16, U17). Input A uses only the current pressure; input C adds the change from the baseline. Numbers are the mean and standard deviation of five trainings with augmentation seeds 0 to 4.

<p align="center">
  <img src="assets/results-accuracy_en.svg" width="100%" alt="Table 1. Posture accuracy on two unseen participants. With the 13 seat channels, inputs A and C give Random Forest 73.3% and 89.7%, SVM 57.3% and 67.7%, Decision Tree 56.3% and 72.5%, heat-map CNN 47.0% and 71.5%. With 17 channels including the backrest: Random Forest 85.6% and 94.6%, SVM 77.1% and 82.9%, Decision Tree 63.0% and 88.1%, heat-map CNN 75.3% and 94.4%. Macro-F1 for 17 channels, input C: Random Forest 93.8, SVM 79.2, Decision Tree 85.5, heat-map CNN 93.5">
</p>

<p align="center">
  <img src="assets/results-recall_en.svg" width="100%" alt="Table 2. Per-posture recall, input C, mean of four models, from seat only to seat plus backrest: upright 93.8 to 97.1, lean forward 54.3 to 76.8, lean back 66.7 to 98.5, lean left 65.3 to 85.7, lean right 63.2 to 76.0, right leg crossed 87.5 to 98.1, left leg crossed 96.7 to 97.8, mean 75.3 to 90.0">
</p>

- Adding the 4 backrest sensors improves all four models. Most of the gain is in leaning back and leaning sideways; leaning forward is still the hardest.
- The server's default model is Random Forest. With input C it ranges from 89.3% to 97.2% across seeds.
- Training uses data augmentation that mirrors left and right, varies body weight and sensor gain, and simulates dead sensors.
- Per-experiment tables and discussion are in [`apps/posture-eval`](apps/posture-eval/README.md) (Korean).

<details>
<summary>Table 1 as text</summary>

| Model | 13 ch A | 13 ch C | 17 ch A | 17 ch C | Macro-F1 (17 ch C) |
| --- | :---: | :---: | :---: | :---: | :---: |
| Random Forest | 73.3 ± 2.1 | 89.7 ± 3.3 | 85.6 ± 1.5 | **94.6 ± 3.1** | 93.8 ± 4.1 |
| SVM | 57.3 ± 10.3 | 67.7 ± 6.7 | 77.1 ± 6.9 | 82.9 ± 3.1 | 79.2 ± 3.2 |
| Decision Tree | 56.3 ± 11.1 | 72.5 ± 3.3 | 63.0 ± 9.7 | 88.1 ± 6.0 | 85.5 ± 7.5 |
| Heat-map CNN | 47.0 ± 3.3 | 71.5 ± 3.0 | 75.3 ± 9.7 | 94.4 ± 2.2 | 93.5 ± 3.2 |

</details>

## Quick start

Run the server and dashboard with the sample sitter, no hardware needed. Requires [uv](https://docs.astral.sh/uv/) and Node.js.

```bash
# Terminal 1: server (http://127.0.0.1:8000)
cd apps/posture-server
uv sync
uv run posture-server serve --source mock --layout seeds/sensor_layout_seat13.json

# Terminal 2: dashboard (http://localhost:3000)
cd apps/dashboard
npm install
npm run dev
```

Open http://localhost:3000. With the real chair on USB, start the server without `--source mock`. Ports, model folders and replaying recordings are under "실행 방법" (How to run) in each app's README.

## Repository layout

| App | What it does | Stack |
| --- | --- | --- |
| [`apps/seat-firmware`](apps/seat-firmware/README.md) | Sensor sampling, frame streaming, vibration motor | ESP32, PlatformIO |
| [`apps/posture-server`](apps/posture-server/README.md) | Frame intake, seating and posture decisions, durations and alerts, storage, API | FastAPI, SQLite |
| [`apps/dashboard`](apps/dashboard/README.md) | Live 3D seat view, baseline capture, model page, settings | Next.js, Three.js |
| [`apps/posture-eval`](apps/posture-eval/README.md) | Recording, augmentation, training and evaluating posture models, model export | Python, scikit-learn, PyTorch |
| [`apps/pressure-map`](apps/pressure-map/README.md) | Experiments interpolating seat values into a pressure map | Python, matplotlib |

```
apps/        one folder per app
docs/        requirements and detailed design (PDF, Korean)
assets/      images for the READMEs
.github/     contributing guide, PR template, CI
```

The app READMEs, [ARCHITECTURE.md](ARCHITECTURE.md), [AGENTS.md](AGENTS.md) and [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) are written in Korean.

## Credits

- **3D avatar:** [X Bot](https://www.mixamo.com/) by Mixamo (Adobe), used as-is from the three.js example file [`Xbot.glb` (r160)](https://github.com/mrdoob/three.js/blob/r160/examples/models/gltf/Xbot.glb) as `apps/dashboard/public/models/xbot.glb`. The postures come from our code rotating its bones.
- **Anatomical skeleton:** [BodyParts3D](https://lifesciencedb.jp/bp3d/), © The Database Center for Life Science (DBCLS), CC BY-SA 2.1 JP, simplified by us.
- Details in [`ATTRIBUTION.md`](apps/dashboard/public/models/ATTRIBUTION.md).

## License

[MIT](LICENSE) © 2026 Team Andante. Participant recordings are not in this repository and are not published.

The MIT license covers only our own code and documentation. The 3D models used by the dashboard keep their authors' terms (sources in [`apps/dashboard/public/models/ATTRIBUTION.md`](apps/dashboard/public/models/ATTRIBUTION.md)).

| File | Author | Terms |
| --- | --- | --- |
| `apps/dashboard/public/models/skeleton.glb` | BodyParts3D, © DBCLS | CC BY-SA 2.1 JP: attribution required, modified copies under the same license |
| `apps/dashboard/public/models/xbot.glb` | Mixamo (Adobe) X Bot, taken from the three.js examples | Adobe terms: use inside an app is allowed, but redistributing the raw file on its own is not, so it has to be replaced before this repository goes public |

---

<div align="center">
<sub>Team <b>Andante</b></sub>
</div>
