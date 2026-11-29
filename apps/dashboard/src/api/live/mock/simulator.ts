import { POSTURE_IDS, type PostureId } from "../types";

/**
 * 가상의 착석자. 대부분 기준 자세(P0)로 앉아 있다가 20~90초 동안 P1~P5로 흐트러지고,
 * AWAY_PROBABILITY만큼 10~30초 자리를 비운다(데모 동안은 0). 자세마다 좌판 4×4 압력 분포가 그럴듯하게 바뀐다.
 * 격자 방향은 sensor_layout.json과 같다: row 0 = 앞, col 0 = 왼쪽, 채널 k = row*4 + col.
 * 등판 2×2(row 0 = 위, col 0 = 왼쪽)는 그 뒤 채널 16~19다. 뒤로 기대면 세게, 앞으로 숙이면 약하게 눌린다.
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
}

const SHAPES: Record<PostureId, Shape> = {
  P0: { lr: 0, fb: 0, load: 1, slump: 0 },
  P1: { lr: 0, fb: 0.6, load: 1.05, slump: 0 },
  P2: { lr: 0, fb: -0.45, load: 0.85, slump: 0 },
  P3: { lr: 0.6, fb: 0, load: 1, slump: 0 },
  P4: { lr: -0.6, fb: 0, load: 1, slump: 0 },
  P5: { lr: 0.08, fb: -0.3, load: 0.78, slump: 1 },
};
const AWAY: Shape = { lr: 0, fb: 0, load: 0, slump: 0 };

/**
 * 기준 자세에서의 압력(0~1, ADC / 4095). 위 행이 앞(무릎 쪽)이다.
 * 사람이 앉은 모양을 흉내 낸다: 좌골이 닿는 뒤쪽 가운데가 가장 높고(2행),
 * 엉덩이 뒤쪽(3행)이 그다음, 앞으로 갈수록 허벅지 두 갈래가 가늘게 이어진다.
 * pressure-map의 예시값 "기준 착석"을 이 레이아웃 방향(0행 = 앞)으로 뒤집은 값이다. 가상값이다.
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
  private remainingMs = uniform(12_000, 20_000);
  private target: Shape = SHAPES.P0;
  private shape: Shape = { ...SHAPES.P0 };
  private elapsedMs = 0;
  private readonly gains = Array.from({ length: 20 }, () => uniform(0.9, 1.1));

  /** 지금 시뮬레이터가 '정답'으로 가진 자세. 자리를 비웠으면 null */
  get posture(): PostureId | null {
    return this.phase.kind === "seated" ? this.phase.posture : null;
  }

  step(dtMs: number): void {
    this.elapsedMs += dtMs;
    this.remainingMs -= dtMs;
    if (this.remainingMs <= 0) this.nextPhase();

    const kPosture = 1 - Math.exp(-dtMs / 1500);
    const kLoad = 1 - Math.exp(-dtMs / 500);
    this.shape = {
      lr: this.shape.lr + (this.target.lr - this.shape.lr) * kPosture,
      fb: this.shape.fb + (this.target.fb - this.shape.fb) * kPosture,
      slump: this.shape.slump + (this.target.slump - this.shape.slump) * kPosture,
      load: this.shape.load + (this.target.load - this.shape.load) * kLoad,
    };
  }

  /** 한 프레임의 ADC 원시값 20개: 좌판 16개 + 등판 4개 */
  sample(): number[] {
    const t = this.elapsedMs;
    const { slump } = this.shape;
    const lr = this.shape.lr + 0.04 * Math.sin((2 * Math.PI * t) / 7000);
    const fb = this.shape.fb + 0.03 * Math.sin((2 * Math.PI * t) / 11_000 + 1);
    const load = this.shape.load * (1 + 0.015 * Math.sin((2 * Math.PI * t) / 4000));

    const raw: number[] = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const colPos = (1.5 - c) / 1.5; // 왼쪽 +1 … 오른쪽 -1
        const rowPos = (1.5 - r) / 1.5; // 앞 +1 … 뒤 -1
        const fLr = Math.max(0.05, 1 + lr * colPos * 0.9);
        const fFb = Math.max(0.05, 1 + fb * rowPos * 0.9);
        const fSlump = r === 3 ? 1 + 0.5 * slump : r === 0 ? 1 - 0.55 * slump : 1;
        const k = r * 4 + c;
        const pressed = BASE[r][c] * FULL_SCALE * load * fLr * fFb * fSlump * this.gains[k];
        const noise = gaussian() * (load > 0.2 ? 35 : 8);
        const v = pressed + noise + 6;
        raw.push(Math.round(Math.min(ADC_MAX, Math.max(0, v))));
      }
    }
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const fLr = Math.max(0.05, 1 + lr * (c === 0 ? 0.6 : -0.6));
        // 뒤로 기대면(fb < 0) 등판이 더 눌린다. 구부정하면 허리가 뜨고 어깨 쪽이 닿는다
        const fFb = Math.max(0.05, 1 - fb * 1.3);
        const fSlump = r === 0 ? 1 + 0.6 * slump : 1 - 0.7 * slump;
        const pressed = BACK_BASE[r][c] * FULL_SCALE * load * fLr * fFb * fSlump * this.gains[16 + r * 2 + c];
        const noise = gaussian() * (load > 0.2 ? 35 : 8);
        raw.push(Math.round(Math.min(ADC_MAX, Math.max(0, pressed + noise + 6))));
      }
    }
    return raw;
  }

  private nextPhase(): void {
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
    const intensity = phase.posture === "P0" ? 1 : uniform(0.8, 1.2);
    this.target = { ...base, lr: base.lr * intensity, fb: base.fb * intensity };
  }
}
