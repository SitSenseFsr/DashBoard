import { sample4x4 } from "@/lib/postureBlend";
import { POSTURE_IDS, type PostureId } from "../types";
import { MOCK_CHANNEL_COUNT, MOCK_SENSOR_LAYOUT } from "./sensorLayout";

/**
 * 가상의 착석자. 데모에서는 기준 자세(P0)에서 시작해 앞(P1)·뒤(P2)·왼쪽(P3)·오른쪽(P4)·다리 꼬기(XR/XL)까지
 * 각 자세를 천천히 오가며 좌판·등판 압력 분포를 보여 준다.
 * 좌판은 mock/sensorLayout.ts의 13개 배치(5×5, row 0 = 앞, col 0 = 왼쪽)다. 센서마다 그 자리의 압력을 만들어 자기 채널에 넣는다.
 * 센서가 없는 채널(C10, C13, C15)은 0이다.
 * 등판 2×2(row 0 = 위, col 0 = 왼쪽)는 채널 16~19다. 뒤로 기대면 세게, 앞으로 숙이면 약하게 눌린다.
 */

type Phase = { kind: "seated"; posture: PostureId } | { kind: "away" };

interface Shape {
  /** 양수면 왼쪽이 무겁다 */
  lr: number;
  /** 양수면 앞쪽이 무겁다 */
  fb: number;
  /** 전체 하중 배율. 0이면 빈 의자 */
  load: number;
  /** 골반이 뒤로 말려 뒷줄에 몰리는 정도 */
  slump: number;
  /** 다리 꼬기: +1 = 오른다리 위, -1 = 왼다리 위 */
  cross: number;
}

const SHAPES: Record<PostureId, Shape> = {
  P0: { lr: 0, fb: 0, load: 1, slump: 0, cross: 0 },
  P1: { lr: 0, fb: 0.5, load: 1.04, slump: 0, cross: 0 },
  P2: { lr: 0, fb: -0.45, load: 0.88, slump: 0, cross: 0 },
  // 좌우 기울기는 다리 꼬기 판정(앞·가운데 줄 비율차 0.55 이상)과 겹치지 않는 범위로 둔다
  P3: { lr: 0.36, fb: 0, load: 1, slump: 0, cross: 0 },
  P4: { lr: -0.36, fb: 0, load: 1, slump: 0, cross: 0 },
  P5: { lr: 0.06, fb: -0.3, load: 0.8, slump: 1, cross: 0 },
};
const CROSS_R_SHAPE: Shape = { lr: 0, fb: 0, load: 0.96, slump: 0, cross: 1 };
const CROSS_L_SHAPE: Shape = { lr: 0, fb: 0, load: 0.96, slump: 0, cross: -1 };
const AWAY: Shape = { lr: 0, fb: 0, load: 0, slump: 0, cross: 0 };

interface DemoStep {
  posture: PostureId;
  shape: Shape;
  durationMs: number;
}

/** 데모에서 순서대로 보여 줄 자세 시나리오. 첫 P0에서 기준을 잡은 뒤 각 자세를 천천히 순환한다 */
const DEMO_CYCLE: readonly DemoStep[] = [
  { posture: "P0", shape: SHAPES.P0, durationMs: 7_000 },
  { posture: "P1", shape: SHAPES.P1, durationMs: 10_000 },
  { posture: "P2", shape: SHAPES.P2, durationMs: 10_000 },
  { posture: "P3", shape: SHAPES.P3, durationMs: 10_000 },
  { posture: "P4", shape: SHAPES.P4, durationMs: 10_000 },
  { posture: "P0", shape: CROSS_R_SHAPE, durationMs: 10_000 },
  { posture: "P0", shape: CROSS_L_SHAPE, durationMs: 10_000 },
];

/**
 * 기준 자세에서의 압력(0~1, ADC / 4095). 위 행이 앞(무릎 쪽)이다.
 * 사람이 앉은 모양을 흉내 낸다: 좌골이 닿는 뒤쪽 가운데가 가장 높고(2행),
 * 엉덩이 뒤쪽(3행)이 그다음, 앞으로 갈수록 허벅지 두 갈래가 가늘게 이어진다.
 * pressure-map의 예시값 "기준 착석"을 이 레이아웃 방향(0행 = 앞)으로 뒤집은 값이다. 가상값이다.
 * 4×4로 적어 두고, 13개 배치의 센서 자리에서는 같은 위치를 보간해 쓴다.
 */
const BASE = [
  [0.1, 0.24, 0.24, 0.1],
  [0.22, 0.48, 0.48, 0.22],
  [0.38, 0.88, 0.88, 0.38],
  [0.3, 0.66, 0.66, 0.3],
];
/** 기준 자세에서 등판에 닿는 압력(0~1). 위 행이 어깨 쪽, 아래 행이 허리 쪽이다. 가상값이다 */
const BACK_BASE = [
  [0.2, 0.2],
  [0.34, 0.34],
];
const BASE_FLAT = BASE.flat();
const ADC_MAX = 4095;
const FULL_SCALE = ADC_MAX;
/** 기준 자세가 끝날 때 자리를 비울 확률. 데모 동안은 늘 앉아 있게 0으로 둔다(원래 0.15) */
const AWAY_PROBABILITY = 0;

const uniform = (a: number, b: number) => a + Math.random() * (b - a);
function gaussian(): number {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export class SitterSimulator {
  private phase: Phase = { kind: "seated", posture: "P0" };
  private remainingMs = uniform(18_000, 30_000);
  private target: Shape = SHAPES.P0;
  private shape: Shape = { ...SHAPES.P0 };
  private elapsedMs = 0;
  /** null이면 과거 기록 백필용 랜덤 모드, 숫자면 실시간 데모용 순환 인덱스 */
  private demoIndex: number | null = null;
  private readonly gains = Array.from({ length: MOCK_CHANNEL_COUNT }, () => uniform(0.9, 1.1));
  /** 채널별 저역통과 노이즈 상태. 매 프레임 값이 튀지 않고 천천히 흐르도록 유지한다 */
  private readonly drift = new Array<number>(MOCK_CHANNEL_COUNT).fill(0);

  /** 지금 시뮬레이터가 '정답'으로 가진 자세. 자리를 비웠으면 null */
  get posture(): PostureId | null {
    return this.phase.kind === "seated" ? this.phase.posture : null;
  }

  /** 과거 백필을 마친 뒤 실시간 데모를 바른 자세(P0)부터 각 자세 순환으로 시작한다 */
  startDemoCycle(): void {
    this.demoIndex = 0;
    const first = DEMO_CYCLE[0];
    this.phase = { kind: "seated", posture: first.posture };
    this.remainingMs = first.durationMs;
    this.target = { ...first.shape };
    this.shape = { ...first.shape };
  }

  step(dtMs: number): void {
    this.elapsedMs += dtMs;
    this.remainingMs -= dtMs;
    if (this.remainingMs <= 0) this.nextPhase();

    const kPosture = 1 - Math.exp(-dtMs / 2800);
    const kLoad = 1 - Math.exp(-dtMs / 1500);
    this.shape = {
      lr: this.shape.lr + (this.target.lr - this.shape.lr) * kPosture,
      fb: this.shape.fb + (this.target.fb - this.shape.fb) * kPosture,
      slump: this.shape.slump + (this.target.slump - this.shape.slump) * kPosture,
      load: this.shape.load + (this.target.load - this.shape.load) * kLoad,
      cross: this.shape.cross + (this.target.cross - this.shape.cross) * kPosture,
    };

    // 2초 시간상수로 부드럽게 변하는 채널별 미세 드리프트(OU 프로세스)
    const kDrift = 1 - Math.exp(-dtMs / 2000);
    const stepSigma = Math.sqrt(2 * kDrift);
    for (let i = 0; i < this.drift.length; i++) {
      this.drift[i] += -this.drift[i] * kDrift + gaussian() * stepSigma;
    }
  }

  /** 한 프레임의 ADC 원시값(채널 순서): 좌판 13개 + 등판 4개, 나머지 채널은 0 */
  sample(): number[] {
    const t = this.elapsedMs;
    const { slump, cross } = this.shape;
    const lr = this.shape.lr + 0.02 * Math.sin((2 * Math.PI * t) / 18_000);
    const fb = this.shape.fb + 0.015 * Math.sin((2 * Math.PI * t) / 26_000 + 1);
    const load = this.shape.load * (1 + 0.008 * Math.sin((2 * Math.PI * t) / 12_000));

    const raw = new Array<number>(MOCK_CHANNEL_COUNT).fill(0);
    const noiseScale = load > 0.2 ? 10 : 2;
    const adc = (pressed: number, channel: number) => {
      const noise = this.drift[channel] * noiseScale;
      return Math.round(Math.min(ADC_MAX, Math.max(0, pressed + noise + 6)));
    };
    const { seat, back } = MOCK_SENSOR_LAYOUT;
    const midR = (seat.rows - 1) / 2;
    const midC = (seat.cols - 1) / 2;
    for (const s of seat.sensors) {
      if (s.channel === null) continue;
      const u = seat.cols > 1 ? s.col / (seat.cols - 1) : 0.5;
      const v = seat.rows > 1 ? s.row / (seat.rows - 1) : 0.5;
      const colPos = 1 - 2 * u; // 왼쪽 +1 … 오른쪽 -1
      const rowPos = 1 - 2 * v; // 앞 +1 … 뒤 -1
      const fLr = Math.max(0.05, 1 + lr * colPos * 0.9);
      const fFb = Math.max(0.05, 1 + fb * rowPos * 0.9);
      const fSlump = s.row === seat.rows - 1 ? 1 + 0.5 * slump : s.row === 0 ? 1 - 0.55 * slump : 1;
      // 다리를 꼬면 위로 올린 다리 쪽(앞·가운데 줄) 허벅지가 떠서 압력이 크게 빠진다
      let fCross = 1;
      if (s.row <= midR) {
        if (cross > 0 && s.col > midC) fCross = Math.max(0.12, 1 - 0.88 * cross);
        else if (cross < 0 && s.col < midC) fCross = Math.max(0.12, 1 - 0.88 * -cross);
      }
      raw[s.channel] = adc(
        sample4x4(BASE_FLAT, u, v) * FULL_SCALE * load * fLr * fFb * fSlump * fCross * this.gains[s.channel],
        s.channel,
      );
    }
    for (const s of back.sensors) {
      if (s.channel === null) continue;
      const fLr = Math.max(0.05, 1 + lr * (s.col === 0 ? 0.6 : -0.6));
      // 뒤로 기대면(fb < 0) 등판이 더 눌린다. 구부정하면 허리가 뜨고 어깨 쪽이 닿는다
      const fFb = Math.max(0.05, 1 - fb * 1.3);
      const fSlump = s.row === 0 ? 1 + 0.6 * slump : 1 - 0.7 * slump;
      raw[s.channel] = adc(
        BACK_BASE[s.row][s.col] * FULL_SCALE * load * fLr * fFb * fSlump * this.gains[s.channel],
        s.channel,
      );
    }
    return raw;
  }

  private nextPhase(): void {
    if (this.demoIndex !== null) {
      this.demoIndex = (this.demoIndex + 1) % DEMO_CYCLE.length;
      const step = DEMO_CYCLE[this.demoIndex];
      this.phase = { kind: "seated", posture: step.posture };
      this.remainingMs = step.durationMs;
      this.target = { ...step.shape };
      return;
    }
    if (this.phase.kind === "seated" && this.phase.posture === "P0") {
      if (Math.random() < AWAY_PROBABILITY) {
        this.setPhase({ kind: "away" }, uniform(10_000, 30_000));
      } else {
        const deviating = POSTURE_IDS.slice(1);
        const posture = deviating[Math.floor(Math.random() * deviating.length)];
        this.setPhase({ kind: "seated", posture }, uniform(20_000, 90_000));
      }
    } else {
      this.setPhase({ kind: "seated", posture: "P0" }, uniform(60_000, 180_000));
    }
  }

  private setPhase(phase: Phase, durationMs: number): void {
    this.phase = phase;
    this.remainingMs = durationMs;
    if (phase.kind === "away") {
      this.target = AWAY;
      return;
    }
    const base = SHAPES[phase.posture];
    const intensity = phase.posture === "P0" ? 1 : uniform(0.85, 1.15);
    this.target = { ...base, lr: base.lr * intensity, fb: base.fb * intensity };
  }
}
