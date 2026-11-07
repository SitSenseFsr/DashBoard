import { POSTURE_IDS, type PostureId } from "@/api/live/types";

/**
 * 센서 16개 값(0~1)으로 아바타 자세를 섞고, 자세별 예시 압력 패턴과의 유사도를 낸다.
 * 디자인 시안(index_1)의 방식을 옮겼다. 자세 분류 모델이 아니라 시각화용 근사다.
 *
 * - 값 순서는 좌판 4×4 행 우선(row 0 = 앞, col 0 = 앉은 사람의 왼쪽)이다.
 * - TEMPLATES는 손으로 정한 자세별 예시값이다. 실측 데이터나 개인 Baseline이 생기면 바꾼다.
 */
export const TEMPLATES: Record<PostureId, readonly number[]> = {
  P0: [0.18, 0.3, 0.3, 0.18, 0.32, 0.48, 0.48, 0.32, 0.45, 0.78, 0.8, 0.44, 0.38, 0.7, 0.72, 0.36],
  P1: [0.4, 0.58, 0.56, 0.38, 0.5, 0.7, 0.68, 0.48, 0.4, 0.62, 0.6, 0.38, 0.15, 0.3, 0.28, 0.14],
  P2: [0.05, 0.1, 0.1, 0.05, 0.15, 0.28, 0.28, 0.14, 0.42, 0.8, 0.82, 0.4, 0.55, 0.92, 0.94, 0.52],
  P3: [0.3, 0.34, 0.18, 0.06, 0.5, 0.6, 0.32, 0.12, 0.72, 0.94, 0.56, 0.2, 0.6, 0.82, 0.44, 0.16],
  P4: [0.06, 0.18, 0.34, 0.3, 0.12, 0.32, 0.6, 0.5, 0.2, 0.56, 0.94, 0.72, 0.16, 0.44, 0.82, 0.6],
  P5: [0.28, 0.42, 0.42, 0.28, 0.48, 0.74, 0.76, 0.46, 0.52, 0.86, 0.84, 0.5, 0.12, 0.24, 0.22, 0.1],
};

const N = 16;
const DEVIATING: readonly PostureId[] = ["P1", "P2", "P3", "P4", "P5"];
/** 자세별 변화 패턴: 각 자세 예시값 − 기준 자세(P0) 예시값 */
const DIFFS = DEVIATING.map((id) => TEMPLATES[id].map((v, k) => v - TEMPLATES.P0[k]));

export type PostureWeights = Record<PostureId, number>;

/**
 * 기준 대비 변화량 d = x − P0를, 자세별 변화 패턴의 음이 아닌 조합으로 나눈다
 * (투영 경사하강으로 푸는 NNLS). 결과는 P0~P5 가중치이고 합이 1이다.
 * 변화 패턴의 합이 1을 넘으면 비율만 남기고, 남는 몫이 P0(기준 자세)가 된다.
 */
export function decompose(x: readonly number[], base: readonly number[] = TEMPLATES.P0): PostureWeights {
  const d = Array.from({ length: N }, (_, k) => (x[k] ?? 0) - base[k]);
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
export function similarity(x: readonly number[]): PostureWeights {
  const dist = POSTURE_IDS.map((id) => TEMPLATES[id].reduce((s, v, k) => s + (v - (x[k] ?? 0)) ** 2, 0));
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
export function synthesize(lr: number, fb: number, slump: number): number[] {
  const T = TEMPLATES;
  return T.P0.map((v, k) => {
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

/** 4×4 값으로 압력 중심(-1~1)과 좌우·앞뒤 균형(f1, f2)을 낸다. posture-server와 같은 정의 */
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
      if (c < cols / 2) left += v;
      else right += v;
      if (r < rows / 2) front += v;
      else back += v;
    }
  }
  const eps = 1e-6;
  return {
    cop: tot > 0 ? { x: sx / tot, y: sy / tot } : null,
    balance: { leftRight: (left - right) / (left + right + eps), frontBack: (front - back) / (front + back + eps) },
  };
}
