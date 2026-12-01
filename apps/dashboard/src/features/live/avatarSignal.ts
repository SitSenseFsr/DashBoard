import { useMemo, useState } from "react";
import { useLiveFrames } from "@/api/live";
import type { SensorGrid } from "@/api/live/types";
import type { PostureId } from "@/api/live/types";
import { pressureStats, type PostureWeights } from "@/lib/postureBlend";
import { FRAME_SMOOTH_MS, IDLE_INTERVAL_MS, smoothFrames, STALE_MS } from "./frameView";

/**
 * 실시간 아바타를 움직이는 압력 신호. 실제 방석은 앉으면 거의 모든 FSR이 3000~4095에 붙고(#104),
 * 센서 하나하나는 접촉 불량으로 혼자 크게 튄다. 그래서 16개 값을 예시 자세 패턴과 비교하는 대신
 * 여러 센서를 묶은 좌우·앞뒤 무게 비율(balance)이 앉은 직후보다 얼마나 바뀌었는지로 기울기를 낸다.
 *
 * - 기준: 앉고 SETTLE_SKIP_MS(앉으며 들썩이는 동안) 뒤 SETTLE_MS 동안의 평균 비율. 앉을 때마다 새로 잡고, 같은 자세로 오래 앉으면
 *   DRIFT_TAU_MS로 아주 천천히 따라간다(FSR이 하중에 천천히 오르는 creep 보정).
 * - 기울기는 두 신호 중 더 크게 움직인 쪽을 쓴다.
 *   1) 덜 눌림(unloading): 기준을 잡을 때 센서마다 값을 기억해 두고, 지금 얼마나 빠졌는지(0~1)를 좌우·앞뒤 절반끼리
 *      평균해 뺀다. 앉으면 거의 다 4000 근처(포화)라 기우는 쪽 값은 더 오를 데가 없고, 반대쪽이 빠지는 것만 보인다.
 *      그래서 비율보다 이 신호가 훨씬 크다(2026-11-24 자세별 녹화: 오른쪽 기울기 U01 −0.36 → −0.46, U02 −0.02 → −0.25).
 *      UNLOAD_DEADBAND를 빼고 UNLOAD_GAIN배 해서 약 0.15 빠지면 그 방향 자세가 끝까지 나온다.
 *      기준이 UNLOAD_MIN_REF보다 약한 센서(안 닿는 자리)는 빼고, 가운데 열·줄은 좌우에 넣지 않는다.
 *      센서 하나는 UNLOAD_CAP까지만 센다. 엉덩이 가장자리 센서 하나가 자세를 조금만 바꿔도 0까지 빠지는 사람이
 *      있어서다(2026-11-24 13개 배치 녹화 4명: U03 C5, U05 C6).
 *      앞뒤는 가운데 열과, 왼쪽·오른쪽 중 덜 빠진 쪽만 본다. 옆으로 기울면 그쪽 앞뒤가 같이 빠지는데 그건 앞뒤 기울기가
 *      아니다. 뒤로 기대면 앞 가운데(C6)가 빠지는 것이 3명에게 공통이었다.
 *   2) 무게 비율(balance): (지금 − 기준)에서 DEADBAND를 빼고 GAIN배. 기준보다 약 0.12 기울면 끝까지 나온다.
 *      포화되지 않은 자리(뒤로 기대기 등)는 이쪽이 더 잘 보인다.
 *   좌우는 P3·P4, 앞뒤는 P1·P2로 섞고, 두 축 중 작은 쪽은 큰 쪽 대비 비율의 제곱만큼 줄여 한 방향 기울기가
 *   다른 자세와 섞이지 않게 한다(옆으로 기울면 앞쪽도 조금 빠진다). 한 번에 튀지 않게 LEAN_TAU_MS로 살짝 부드럽게 한다.
 * - 다리를 꼬면 올린 다리 쪽 허벅지와 엉덩이까지 들려서 반대쪽으로 기운 것처럼 보인다(녹화 3명 모두).
 *   그래서 꼰 정도만큼 기울기 신호를 줄인다. 꼬고 있는 동안은 다리 꼬기 자세가 보인다.
 * - 등받이(2×2, 2026-12-01): 앉은 직후보다 등판 전체가 더 눌리면 뒤로 기대기, 왼쪽(C16·C17)과 오른쪽(C18·C19) 중
 *   더 눌린 쪽으로 기울기를 낸다(backLean). 좌판 신호와 축마다 더 크게 움직인 쪽을 쓴다. 12/1 녹화 3명에서 뒤로 기대면
 *   4개가 0.5~0.95로 눌렸고, 바른 자세에서는 거의 0이었다. 옆으로 기대면 그쪽 두 개만 눌렸다.
 * - 접촉 불량: 순간 0인 값은 빼고(smoothFrames skipDropouts), 못 읽은 채널은 HOLD_MS까지 직전 값을 쓴다.
 * - 다리 꼬기: 위로 올린 다리의 허벅지가 좌판에서 떠서 그쪽 앞·가운데 줄 센서가 거의 0이 된다(오른다리 C11·C12·C9,
 *   왼다리 C4·C7·C2). 앞·가운데 줄에서 가벼운 쪽 합 ÷ 무거운 쪽 합이 꼬면 0.05~0.38, 옆으로 기울면 0.4 이상이라
 *   1 − 그 비율로 판단한다(thighCrossScore). 기준을 잡지 않으므로 꼰 채로 앉아도, 오래 꼬고 있어도 그대로 보인다.
 */
export const AVATAR_GAIN = 10;
const DEADBAND = 0.015;
/** 덜 눌림 신호: 약 0.15 빠지면 끝까지 */
export const UNLOAD_GAIN = 8;
const UNLOAD_DEADBAND = 0.02;
/** 기준이 이보다 약한 센서는 덜 눌림 평균에서 뺀다(0~1) */
const UNLOAD_MIN_REF = 0.15;
/** 센서 하나의 덜 눌림은 이만큼까지만 센다. 엉덩이 가장자리 센서 하나가 혼자 0까지 빠져 자세가 뒤집히지 않게 한다 */
const UNLOAD_CAP = 0.2;
const SETTLE_SKIP_MS = 1000;
const SETTLE_MS = 3000;
const LEAN_TAU_MS = 200;
const HOLD_MS = 1500;
const DRIFT_TAU_MS = 60_000;
/** 다리 꼬기: |thighCrossScore|가 START부터 보이기 시작해 FULL에서 끝까지 꼰다 */
const CROSS_START = 0.55;
const CROSS_FULL = 0.65;
/** 무거운 쪽 앞 센서 평균이 이보다 약하면(앞쪽이 거의 빔) 다리 꼬기를 보지 않는다(0~1) */
const CROSS_MIN_FRONT = 0.25;
const CROSS_TAU_MS = 400;
/** 등받이: 앉은 직후보다 평균 BACK_DEADBAND 넘게 더 눌리면 기울기 시작, 약 0.48이면 끝까지 */
export const BACK_GAIN = 2.5;
const BACK_DEADBAND = 0.08;
/**
 * 지금 자세 카드에 보일 자세. 아바타가 그 자세 쪽으로 SHOW_ENTER 이상 움직이면 그 자세로 바꾸고,
 * SHOW_LEAVE 아래로 내려오면 바른 자세로 돌아간다. 경계에서 글자가 깜빡이지 않게 들어갈 때와 나올 때를 다르게 둔다.
 * 다리 꼬기도 같은 값(아바타 다리를 꼰 정도)으로 정한다.
 */
const SHOW_ENTER = 0.5;
const SHOW_LEAVE = 0.3;
/**
 * 새 기울기 자세는 이만큼 이어져야 카드에 보인다. 다리를 꼬거나 풀 때는 허벅지가 들리는 것이 꼬기로 잡히기 전에
 * 잠깐 기울기로 보인다(12/1 녹화 재생: 1~2초 "뒤로 기댔어요"·"옆으로 기울었어요"). 다리 꼬기가 바뀌면 다시 센다.
 * 바른 자세로 돌아오는 것과 다리 꼬기는 바로 보인다.
 */
const POSTURE_HOLD_MS = 1500;
const DEVIATING: readonly PostureId[] = ["P1", "P2", "P3", "P4", "P5"];

const NEUTRAL: PostureWeights = { P0: 1, P1: 0, P2: 0, P3: 0, P4: 0, P5: 0 };

type Balance = { lr: number; fb: number };

/** 아바타를 움직이는 값: 자세 비율과 다리 꼬기(+ = 오른다리를 위로, − = 왼다리를 위로, 0~1 크기) */
export interface AvatarMotion {
  weights: PostureWeights;
  cross: number;
  /** 아바타가 지금 보이는 자세(지금 자세 카드가 쓴다) */
  posture: PostureId;
  /** 아바타가 다리를 꼬고 있는가: 1 = 오른다리 위, −1 = 왼다리 위, 0 = 안 꼼 */
  crossSide: 1 | 0 | -1;
  /** posture·crossSide가 지금 값이 된 frame 시각(ms). 지속 시간을 잰다 */
  since: number;
  /** 이번 frame 시각(ms) */
  t: number;
}

/** 자세 비율에서 보일 자세를 고른다. 지금 보이는 자세(prev)는 SHOW_LEAVE까지 유지한다 */
export function shownPosture(w: PostureWeights, prev: PostureId): PostureId {
  let best: PostureId = "P0";
  for (const id of DEVIATING) if (w[id] > (best === "P0" ? 0 : w[best])) best = id;
  if (prev !== "P0" && w[prev] >= SHOW_LEAVE && !(best !== prev && w[best] >= SHOW_ENTER && w[best] > w[prev])) return prev;
  return best !== "P0" && w[best] >= SHOW_ENTER ? best : "P0";
}

/** 다리 꼬기 정도에서 보일 쪽을 고른다 */
export function shownCross(cross: number, prev: 1 | 0 | -1): 1 | 0 | -1 {
  if (prev !== 0 && Math.sign(cross) === prev && Math.abs(cross) >= SHOW_LEAVE) return prev;
  return Math.abs(cross) >= SHOW_ENTER ? (cross > 0 ? 1 : -1) : 0;
}

/** 채널 순서 값을 격자 행 우선으로 놓는다. 못 읽은 값(NaN)은 그대로 둔다 */
function rowMajor(grid: SensorGrid, norm: readonly number[]): number[] {
  const out = new Array<number>(grid.rows * grid.cols).fill(0);
  for (const s of grid.sensors) {
    if (s.channel !== null && s.row < grid.rows && s.col < grid.cols) out[s.row * grid.cols + s.col] = norm[s.channel] ?? 0;
  }
  return out;
}

/** 떨림(deadband)을 빼고 gain배. 아직 1로 자르지 않는다(두 축 크기를 비교한 뒤 자른다) */
function soft(d: number, gain = AVATAR_GAIN, deadband = DEADBAND): number {
  return Math.sign(d) * gain * Math.max(0, Math.abs(d) - deadband);
}

/** 두 신호를 각자 −1~1로 바꾼 뒤 더 크게 움직인 쪽 */
function stronger(a: number, b: number): number {
  return Math.abs(a) >= Math.abs(b) ? a : b;
}

/**
 * 기준(ref, 센서마다 앉은 직후 값) 대비 덜 눌림으로 낸 좌우·앞뒤 기울기. 부호는 balance와 같다:
 * lr + = 오른쪽이 빠짐(왼쪽이 무거움), fb + = 뒤쪽이 빠짐(앞이 무거움).
 * values·ref는 행 우선(row 0 = 앞, col 0 = 앉은 사람의 왼쪽). cross는 다리 꼰 정도(−1~1): 꼰 만큼 좌우에서는
 * 앞쪽 절반을, 앞뒤에서는 올린 다리 쪽 앞 센서를 덜 센다(올린 허벅지가 떠서 빠지는 것은 기울기가 아니다).
 */
export function unloadLean(
  values: readonly number[], ref: readonly number[], rows: number, cols: number, cross = 0,
): Balance {
  const thigh = 1 - Math.min(1, Math.abs(cross));
  const midR = (rows - 1) / 2;
  const midC = (cols - 1) / 2;
  // [합, 무게]: 좌우 절반, 앞뒤 절반의 왼쪽·오른쪽·가운데 열
  const acc = () => [0, 0];
  const lr = { l: acc(), r: acc() };
  const half = { f: { l: acc(), r: acc(), c: acc() }, b: { l: acc(), r: acc(), c: acc() } };
  const add = (a: number[], u: number, w = 1) => {
    a[0] += w * u;
    a[1] += w;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const base = ref[k] ?? 0;
      const x = values[k];
      if (!(base >= UNLOAD_MIN_REF) || !Number.isFinite(x)) continue;
      const u = Math.min(UNLOAD_CAP, Math.max(0, (base - x) / base));
      if (c < midC) add(lr.l, u);
      else if (c > midC) add(lr.r, u);
      if (r === midR) continue;
      const h = r < midR ? half.f : half.b;
      add(c < midC ? h.l : c > midC ? h.r : h.c, u);
    }
  }
  const mean = (a: number[]) => (a[1] > 0 ? a[0] / a[1] : 0);
  // 앞뒤는 가운데 열과, 왼쪽·오른쪽 중 덜 빠진 쪽만 본다. 옆으로 기울면 한쪽 앞뒤가 같이 빠지는데 그건 앞뒤 기울기가 아니다
  const common = (h: { l: number[]; r: number[]; c: number[] }) => {
    const parts = [h.c[1] > 0 ? mean(h.c) : null, h.l[1] > 0 && h.r[1] > 0 ? Math.min(mean(h.l), mean(h.r)) : null]
      .filter((x): x is number => x !== null);
    return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  };
  // 다리를 꼬면 꼰 쪽 허벅지·엉덩이가 들려서 생기는 변화라 기울기로 보지 않는다
  return { lr: thigh * (mean(lr.r) - mean(lr.l)), fb: thigh * (common(half.b) - common(half.f)) };
}

/**
 * 등받이 기준(ref, 앉은 직후 값) 대비 변화로 낸 기울기. 부호는 balance와 같다: lr + = 왼쪽이 더 눌림(왼쪽으로 기댐),
 * fb − = 등판이 더 눌림(뒤로 기댐), + = 등판에서 떨어짐(앞으로). values·ref는 행 우선(row 0 = 위, col 0 = 앉은 사람의 왼쪽).
 * 가운데 열은 좌우에 넣지 않는다. 등받이 센서가 없으면 0.
 */
export function backLean(values: readonly number[], ref: readonly number[], cols: number): Balance {
  const midC = (cols - 1) / 2;
  let all = 0;
  let n = 0;
  const side = { l: [0, 0], r: [0, 0] };
  values.forEach((x, k) => {
    if (!Number.isFinite(x)) return;
    const d = x - (ref[k] ?? 0);
    all += d;
    n++;
    const c = k % cols;
    const s = c < midC ? side.l : c > midC ? side.r : null;
    if (s) {
      s[0] += d;
      s[1] += 1;
    }
  });
  if (!n) return { lr: 0, fb: 0 };
  const mean = (a: number[]) => (a[1] ? a[0] / a[1] : 0);
  return { lr: mean(side.l) - mean(side.r), fb: -all / n };
}

/**
 * 다리 꼬기 점수(−1~1). + = 오른쪽 허벅지가 가벼움(오른다리를 위로 꼼), − = 왼쪽 허벅지가 가벼움.
 * 앞쪽 절반과 가운데 줄에서 가벼운 쪽 합 ÷ 무거운 쪽 합을 1에서 뺀 값이다. 2026-11-24 13개 배치 녹화(3명)에서
 * 다리를 꼬면 0.62~1.0, 옆으로 기울면 그쪽 앞도 같이 빠지지만 0.6 이하였다(U05 오른쪽 기울기가 가장 가까웠다).
 * values는 행 우선(row 0 = 앞, col 0 = 앉은 사람의 왼쪽). 가운데 열은 쓰지 않는다. 앞쪽이 거의 비면 0.
 */
export function thighCrossScore(values: readonly number[], rows: number, cols: number): number {
  const midR = (rows - 1) / 2;
  const midC = (cols - 1) / 2;
  let fl = 0;
  let fr = 0;
  let n = 0;
  for (let r = 0; r <= midR; r++) {
    for (let c = 0; c < cols; c++) {
      const x = values[r * cols + c] ?? 0;
      if (!Number.isFinite(x) || c === midC) continue;
      if (c < midC) fl += x;
      else fr += x;
      n++;
    }
  }
  const heavy = Math.max(fl, fr);
  if (n === 0 || heavy < (CROSS_MIN_FRONT * n) / 2) return 0;
  return Math.sign(fl - fr) * (1 - Math.min(fl, fr) / heavy);
}

/** 다리 꼬기 점수를 0~1 크기(부호 유지)로 바꾼다 */
export function crossAmount(score: number): number {
  const m = (Math.abs(score) - CROSS_START) / (CROSS_FULL - CROSS_START);
  return Math.sign(score) * Math.min(1, Math.max(0, m));
}

/**
 * 기준 대비 좌우(lr, + = 왼쪽이 무거움)·앞뒤(fb, + = 앞이 무거움) 변화를 자세 비율로 바꾼다.
 * unload를 주면(덜 눌림 신호, 같은 부호) 축마다 두 신호 중 더 크게 움직인 쪽을 쓴다.
 */
export function leanWeights(dlr: number, dfb: number, unload?: Balance, back?: Balance): PostureWeights {
  let lr = soft(dlr);
  let fb = soft(dfb);
  if (unload) {
    lr = stronger(lr, soft(unload.lr, UNLOAD_GAIN, UNLOAD_DEADBAND));
    fb = stronger(fb, soft(unload.fb, UNLOAD_GAIN, UNLOAD_DEADBAND));
  }
  if (back) {
    lr = stronger(lr, soft(back.lr, BACK_GAIN, BACK_DEADBAND));
    fb = stronger(fb, soft(back.fb, BACK_GAIN, BACK_DEADBAND));
  }
  // 작은 축은 큰 축 대비 비율의 제곱만큼 줄인다. 옆으로 기울면 앞뒤도 조금 빠지므로 한 방향이 다른 자세와 섞이지 않게 한다
  const a = Math.abs(lr);
  const b = Math.abs(fb);
  if (a > b) fb *= (b / a) ** 2;
  else if (b > a) lr *= (a / b) ** 2;
  lr = Math.max(-1, Math.min(1, lr));
  fb = Math.max(-1, Math.min(1, fb));
  const w = { P0: 0, P1: Math.max(0, fb), P2: Math.max(0, -fb), P3: Math.max(0, lr), P4: Math.max(0, -lr), P5: 0 };
  const sum = w.P1 + w.P2 + w.P3 + w.P4;
  if (sum > 1) for (const k of ["P1", "P2", "P3", "P4"] as const) w[k] /= sum;
  w.P0 = Math.max(0, 1 - Math.min(1, sum));
  return w;
}

export class AvatarSignal {
  private last: number[] = [];
  private lastAt: number[] = [];
  private ref: { balance: Balance; cells: number[]; back: number[] } | null = null;
  private lean: Balance = { lr: 0, fb: 0 };
  private unload: Balance = { lr: 0, fb: 0 };
  private back: Balance = { lr: 0, fb: 0 };
  private cross = 0;
  private shown: { posture: PostureId; crossSide: 1 | 0 | -1; since: number } | null = null;
  private pending: { posture: PostureId; since: number } | null = null;
  private settle: { lr: number; fb: number; cells: number[]; back: number[]; n: number; from: number; until: number } | null = null;
  private prevT: number | null = null;
  private prevCrossT: number | null = null;

  reset(): void {
    this.ref = null;
    this.settle = null;
    this.prevT = null;
    this.prevCrossT = null;
    this.cross = 0;
    this.shown = null;
    this.pending = null;
  }

  /** 아바타 움직임에 카드에 보일 자세와 그 지속 시작 시각을 붙인다 */
  private withShown(weights: PostureWeights, cross: number, t: number): AvatarMotion {
    const prev = this.shown ?? { posture: "P0" as PostureId, crossSide: 0 as const, since: t };
    const crossSide = shownCross(cross, prev.crossSide);
    const candidate = shownPosture(weights, prev.posture);
    let posture = prev.posture;
    if (candidate === prev.posture || candidate === "P0") {
      posture = candidate;
      this.pending = null;
    } else {
      if (!this.pending || this.pending.posture !== candidate || crossSide !== prev.crossSide) {
        this.pending = { posture: candidate, since: t };
      }
      if (t - this.pending.since >= POSTURE_HOLD_MS) posture = candidate;
    }
    const since = posture === prev.posture && crossSide === prev.crossSide ? prev.since : t;
    this.shown = { posture, crossSide, since };
    return { weights, cross, posture, crossSide, since, t };
  }

  /**
   * values: 행 우선 0~1, NaN = 이번에 못 읽음. t: frame 시각(ms). back: 등받이 값(행 우선, row 0 = 위)과 열 수. 없으면 좌판만 본다.
   * 앉아 있지 않으면 기준을 버리고 null, 기준을 잡는 동안은 기준 자세(P0)를 돌려준다. 다리 꼬기는 기준 없이 바로 낸다.
   */
  update(
    values: readonly number[], rows: number, cols: number, seated: boolean, t: number,
    back: { values: readonly number[]; cols: number } = { values: [], cols: 1 },
  ): AvatarMotion | null {
    const v = this.fill(values, t);
    const bv = back.values.map((x) => (Number.isFinite(x) ? x : 0));
    if (!seated) {
      this.reset();
      return null;
    }
    const crossDt = this.prevCrossT === null ? 0 : Math.max(0, t - this.prevCrossT);
    this.prevCrossT = t;
    const target = crossAmount(thighCrossScore(v, rows, cols));
    this.cross += (crossDt > 0 ? 1 - Math.exp(-crossDt / CROSS_TAU_MS) : 1) * (target - this.cross);
    const cross = this.cross;
    const { leftRight: lr, frontBack: fb } = pressureStats(v, rows, cols).balance;
    if (!this.ref) {
      if (!this.settle) {
        this.settle = {
          lr: 0, fb: 0, cells: new Array<number>(v.length).fill(0), back: new Array<number>(bv.length).fill(0), n: 0,
          from: t + SETTLE_SKIP_MS, until: t + SETTLE_SKIP_MS + SETTLE_MS,
        };
      }
      const st = this.settle;
      if (t < st.from) return this.withShown(NEUTRAL, cross, t);
      st.lr += lr;
      st.fb += fb;
      v.forEach((x, k) => (st.cells[k] += x));
      bv.forEach((x, k) => (st.back[k] = (st.back[k] ?? 0) + x));
      st.n += 1;
      if (t < st.until) return this.withShown(NEUTRAL, cross, t);
      this.ref = { balance: { lr: st.lr / st.n, fb: st.fb / st.n }, cells: st.cells.map((x) => x / st.n), back: st.back.map((x) => x / st.n) };
      this.settle = null;
      this.lean = { lr: 0, fb: 0 };
      this.unload = { lr: 0, fb: 0 };
      this.back = { lr: 0, fb: 0 };
      this.prevT = t;
    }
    const ref = this.ref;
    const dt = this.prevT === null ? 0 : Math.max(0, t - this.prevT);
    this.prevT = t;
    const a = 1 - Math.exp(-dt / DRIFT_TAU_MS);
    ref.balance.lr += a * (lr - ref.balance.lr);
    ref.balance.fb += a * (fb - ref.balance.fb);
    for (let k = 0; k < ref.cells.length; k++) ref.cells[k] += a * ((v[k] ?? 0) - ref.cells[k]);
    for (let k = 0; k < ref.back.length; k++) ref.back[k] += a * ((bv[k] ?? 0) - ref.back[k]);
    // 다리를 꼰 만큼 허벅지(앞쪽) 변화를 기울기에서 뺀다. 비율 신호는 앞 무게가 통째로 바뀌므로 그만큼 줄인다
    // 꼬는 순간에는 부드럽게 한 cross가 아직 작아서 허벅지가 들린 것이 먼저 기울기로 보인다(12/1 녹화 재생: 꼬고 1~2.5초
    // "뒤로 기댔어요"·"옆으로 기울었어요"). 이번 frame이 더 꼬였으면 그 값으로 줄인다. 풀 때는 부드러운 값이 더 커서 그대로다
    const crossNow = Math.abs(target) > Math.abs(cross) ? target : cross;
    const thigh = 1 - Math.min(1, Math.abs(crossNow));
    const u = unloadLean(v, ref.cells, rows, cols, crossNow);
    const b = 1 - Math.exp(-dt / LEAN_TAU_MS);
    this.lean.lr += b * (thigh * (lr - ref.balance.lr) - this.lean.lr);
    this.lean.fb += b * (thigh * (fb - ref.balance.fb) - this.lean.fb);
    this.unload.lr += b * (u.lr - this.unload.lr);
    this.unload.fb += b * (u.fb - this.unload.fb);
    // 등받이: 다리를 꼰 만큼 좌우는 덜 센다(꼬면서 한쪽 어깨를 기대는 경우가 있었다)
    const bk = backLean(bv, ref.back, back.cols);
    this.back.lr += b * (thigh * bk.lr - this.back.lr);
    this.back.fb += b * (bk.fb - this.back.fb);
    return this.withShown(leanWeights(this.lean.lr, this.lean.fb, this.unload, this.back), cross, t);
  }

  /** 못 읽은 채널은 HOLD_MS까지 직전 값, 그보다 오래면 0 */
  private fill(values: readonly number[], t: number): number[] {
    return values.map((x, k) => {
      if (Number.isFinite(x)) {
        this.last[k] = x;
        this.lastAt[k] = t;
        return x;
      }
      const at = this.lastAt[k];
      return at !== undefined && t - at <= HOLD_MS ? this.last[k] : 0;
    });
  }
}

/**
 * 20Hz frame으로 아바타 자세 비율과 다리 꼬기를 낸다(10Hz로 갱신). 꺼져 있거나 frame이 없거나 끊겼거나
 * 앉아 있지 않으면 null이다(그때는 1초 값으로 움직인다).
 */
export function useAvatarWeights(
  enabled: boolean,
  lastSecondT: number | null,
  grid: SensorGrid,
  seated: boolean,
  back?: SensorGrid,
): AvatarMotion | null {
  const { frames } = useLiveFrames(enabled ? 100 : IDLE_INTERVAL_MS);
  const [signal] = useState(() => new AvatarSignal());
  return useMemo(() => {
    const last = frames.at(-1);
    if (!enabled || !last) return null;
    if (lastSecondT !== null && lastSecondT - last.t > STALE_MS) return null;
    const norm = smoothFrames(frames, FRAME_SMOOTH_MS, true);
    if (!norm) return null;
    const wiredBack = back && back.sensors.some((s) => s.channel !== null) ? { values: rowMajor(back, norm), cols: back.cols } : undefined;
    return signal.update(rowMajor(grid, norm), grid.rows, grid.cols, seated, last.t, wiredBack);
  }, [enabled, frames, lastSecondT, grid, seated, signal, back]);
}
