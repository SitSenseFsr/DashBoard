import { POSTURE_IDS, type PostureId } from "@/api/live/types";
import { allCells, type Cell, cellsKey } from "./barnes";

/**
 * 좌판 센서 값(0~1)으로 아바타 자세를 섞고, 자세별 예시 압력 패턴과의 유사도를 낸다.
 * 디자인 시안(index_1)의 방식을 옮겼다. 자세 분류 모델이 아니라 시각화용 근사다.
 *
 * - 값 순서는 좌판 4×4 행 우선(row 0 = 앞, col 0 = 앉은 사람의 왼쪽)이다.
 * - TEMPLATES는 손으로 정한 자세별 예시값이다. 실측 데이터나 개인 Baseline이 생기면 바꾼다.
 * - 다른 배치(13개, 5×5 격자)는 templatesFor로 4×4 예시값을 센서 위치에 맞춰 옮겨 쓴다.
 */
export const TEMPLATES: Record<PostureId, readonly number[]> = {
  P0: [0.18, 0.3, 0.3, 0.18, 0.32, 0.48, 0.48, 0.32, 0.45, 0.78, 0.8, 0.44, 0.38, 0.7, 0.72, 0.36],
  P1: [0.4, 0.58, 0.56, 0.38, 0.5, 0.7, 0.68, 0.48, 0.4, 0.62, 0.6, 0.38, 0.15, 0.3, 0.28, 0.14],
  P2: [0.05, 0.1, 0.1, 0.05, 0.15, 0.28, 0.28, 0.14, 0.42, 0.8, 0.82, 0.4, 0.55, 0.92, 0.94, 0.52],
  P3: [0.3, 0.34, 0.18, 0.06, 0.5, 0.6, 0.32, 0.12, 0.72, 0.94, 0.56, 0.2, 0.6, 0.82, 0.44, 0.16],
  P4: [0.06, 0.18, 0.34, 0.3, 0.12, 0.32, 0.6, 0.5, 0.2, 0.56, 0.94, 0.72, 0.16, 0.44, 0.82, 0.6],
  P5: [0.28, 0.42, 0.42, 0.28, 0.48, 0.74, 0.76, 0.46, 0.52, 0.86, 0.84, 0.5, 0.12, 0.24, 0.22, 0.1],
};

export type PostureTemplates = Record<PostureId, readonly number[]>;
export type PostureWeights = Record<PostureId, number>;

const DEVIATING: readonly PostureId[] = ["P1", "P2", "P3", "P4", "P5"];
const diffsCache = new WeakMap<PostureTemplates, number[][]>();
/** 자세별 변화 패턴: 각 자세 예시값 − 기준 자세(P0) 예시값 */
function diffsOf(T: PostureTemplates): number[][] {
  let d = diffsCache.get(T);
  if (!d) {
    d = DEVIATING.map((id) => T[id].map((v, k) => v - T.P0[k]));
    diffsCache.set(T, d);
  }
  return d;
}

/** 4×4 예시값을 단위 좌표(u, v: 0~1, u = 왼쪽→오른쪽, v = 앞→뒤)에서 겹선형 보간한다 */
export function sample4x4(values: readonly number[], u: number, v: number): number {
  const x = Math.min(3, Math.max(0, u * 3));
  const y = Math.min(3, Math.max(0, v * 3));
  const c0 = Math.min(2, Math.floor(x));
  const r0 = Math.min(2, Math.floor(y));
  const fx = x - c0;
  const fy = y - r0;
  const at = (r: number, c: number) => values[r * 4 + c];
  return (
    at(r0, c0) * (1 - fx) * (1 - fy) + at(r0, c0 + 1) * fx * (1 - fy) + at(r0 + 1, c0) * (1 - fx) * fy + at(r0 + 1, c0 + 1) * fx * fy
  );
}

const templateCache = new Map<string, PostureTemplates>();
/**
 * rows×cols 격자(행 우선)의 자세별 예시값. 센서가 있는 칸은 4×4 예시값을 같은 위치에서 보간한 값,
 * 센서가 없는 칸은 0이다. 4×4 전체 배치면 TEMPLATES 그대로다.
 */
export function templatesFor(rows: number, cols: number, cells: readonly Cell[] = allCells(rows, cols)): PostureTemplates {
  if (rows === 4 && cols === 4 && cells.length === 16) return TEMPLATES;
  const key = `${rows}x${cols}:${cellsKey(cells)}`;
  let T = templateCache.get(key);
  if (!T) {
    const make = (src: readonly number[]) => {
      const out = new Array<number>(rows * cols).fill(0);
      for (const [r, c] of cells) out[r * cols + c] = sample4x4(src, cols > 1 ? c / (cols - 1) : 0.5, rows > 1 ? r / (rows - 1) : 0.5);
      return out;
    };
    T = {} as Record<PostureId, number[]>;
    for (const id of POSTURE_IDS) T[id] = make(TEMPLATES[id]);
    templateCache.set(key, T);
  }
  return T;
}

/**
 * 기준 대비 변화량 d = x − P0를, 자세별 변화 패턴의 음이 아닌 조합으로 나눈다
 * (투영 경사하강으로 푸는 NNLS). 결과는 P0~P5 가중치이고 합이 1이다.
 * 변화 패턴의 합이 1을 넘으면 비율만 남기고, 남는 몫이 P0(기준 자세)가 된다.
 */
export function decompose(x: readonly number[], base?: readonly number[], T: PostureTemplates = TEMPLATES): PostureWeights {
  const N = T.P0.length;
  const DIFFS = diffsOf(T);
  const b = base ?? T.P0;
  const d = Array.from({ length: N }, (_, k) => (x[k] ?? 0) - (b[k] ?? 0));
  const a = [0, 0, 0, 0, 0];
  for (let it = 0; it < 160; it++) {
    const r = d.map((dv, k) => DIFFS.reduce((s, D, j) => s + a[j] * D[k], 0) - dv);
    for (let j = 0; j < 5; j++) {
      let g = 0;
      for (let k = 0; k < N; k++) g += DIFFS[j][k] * r[k];
      a[j] = Math.max(0, a[j] - 0.2 * g);
    }
  }
  const sum = a.reduce((s, v) => s + v, 0);
  if (sum > 1) for (let j = 0; j < 5; j++) a[j] /= sum;
  const w = { P0: Math.max(0, 1 - Math.min(1, sum)) } as PostureWeights;
  DEVIATING.forEach((id, j) => (w[id] = a[j]));
  return w;
}

/**
 * 자세별 예시 패턴과의 유사도(소프트맥스, 합 1). 거리가 가장 가까운 자세가 가장 크다.
 * 자세 분류 확률이 아니다. 분류 모델이 생기면 그 확률(predict_proba)을 보여 준다.
 */
export function similarity(x: readonly number[], T: PostureTemplates = TEMPLATES): PostureWeights {
  const dist = POSTURE_IDS.map((id) => T[id].reduce((s, v, k) => s + (v - (x[k] ?? 0)) ** 2, 0));
  const m = Math.min(...dist);
  const e = dist.map((v) => Math.exp(-(v - m) / 0.06));
  const z = e.reduce((s, v) => s + v, 0);
  const out = {} as PostureWeights;
  POSTURE_IDS.forEach((id, i) => (out[id] = e[i] / z));
  return out;
}

export function topPosture(w: PostureWeights): PostureId {
  return POSTURE_IDS.reduce((best, id) => (w[id] > w[best] ? id : best), "P0" as PostureId);
}

/**
 * 직접 조작용 가상 센서값. lr: -1(왼쪽)~1(오른쪽), fb: -1(뒤로 기대기)~1(앞으로 숙이기),
 * slump: 0~1(등 말림). 기준 자세에서 각 자세 예시값 쪽으로 비율만큼 옮긴다.
 */
export function synthesize(lr: number, fb: number, slump: number, T: PostureTemplates = TEMPLATES): number[] {
  return T.P0.map((v, k) => {
    // 센서가 없는 칸(모든 예시값 0)은 0으로 둔다
    if (POSTURE_IDS.every((id) => T[id][k] === 0)) return 0;
    const x =
      v +
      Math.max(0, -lr) * (T.P3[k] - v) +
      Math.max(0, lr) * (T.P4[k] - v) +
      Math.max(0, fb) * (T.P1[k] - v) +
      Math.max(0, -fb) * (T.P2[k] - v) +
      slump * (T.P5[k] - v);
    return Math.min(1, Math.max(0.02, x));
  });
}

/**
 * 행 우선 rows×cols 값으로 압력 중심(-1~1)과 좌우·앞뒤 균형(f1, f2)을 낸다. posture-server와 같은 정의다.
 * 홀수 격자(5×5)의 가운데 열·가운데 줄은 좌우·앞뒤 어느 쪽에도 넣지 않는다. 센서가 없는 칸은 0이다.
 */
export function pressureStats(x: readonly number[], rows = 4, cols = 4) {
  let tot = 0;
  let sx = 0;
  let sy = 0;
  let left = 0;
  let right = 0;
  let front = 0;
  let back = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = x[r * cols + c] ?? 0;
      tot += v;
      sx += v * ((c / (cols - 1)) * 2 - 1);
      sy += v * ((r / (rows - 1)) * 2 - 1);
      if (c < (cols - 1) / 2) left += v;
      else if (c > (cols - 1) / 2) right += v;
      if (r < (rows - 1) / 2) front += v;
      else if (r > (rows - 1) / 2) back += v;
    }
  }
  const eps = 1e-6;
  return {
    cop: tot > 0 ? { x: sx / tot, y: sy / tot } : null,
    balance: { leftRight: (left - right) / (left + right + eps), frontBack: (front - back) / (front + back + eps) },
  };
}
