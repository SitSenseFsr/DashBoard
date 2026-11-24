import { useMemo, useState } from "react";
import { useLiveFrames } from "@/api/live";
import type { SensorGrid } from "@/api/live/types";
import { pressureStats, type PostureWeights } from "@/lib/postureBlend";
import { FRAME_SMOOTH_MS, IDLE_INTERVAL_MS, smoothFrames, STALE_MS } from "./frameView";

/**
 * 실시간 아바타를 움직이는 압력 신호. 실제 방석은 앉으면 거의 모든 FSR이 3000~4095에 붙고(#104),
 * 센서 하나하나는 접촉 불량으로 혼자 크게 튄다. 그래서 16개 값을 예시 자세 패턴과 비교하는 대신
 * 여러 센서를 묶은 좌우·앞뒤 무게 비율(balance)이 앉은 직후보다 얼마나 바뀌었는지로 기울기를 낸다.
 *
 * - 기준: 앉고 SETTLE_SKIP_MS(앉으며 들썩이는 동안) 뒤 SETTLE_MS 동안의 평균 비율. 앉을 때마다 새로 잡고, 같은 자세로 오래 앉으면
 *   DRIFT_TAU_MS로 아주 천천히 따라간다(FSR이 하중에 천천히 오르는 creep 보정).
 * - 기울기: (지금 − 기준)에서 DEADBAND만큼의 떨림을 빼고 GAIN배. 2026-11-24 실제 착석 측정에서 바른 자세의
 *   떨림은 ±0.01이었고, 왼쪽으로 기운 채 유지하면 변화가 0.06 정도로 작았다(왼쪽은 이미 포화, 오른쪽만 조금 빠짐).
 *   그래서 기준보다 약 0.1 기울면 그 방향 자세가 끝까지 나오게 한다. 좌우는 P3·P4, 앞뒤는 P1·P2로 섞고,
 *   두 축 중 작은 쪽은 큰 쪽 대비 비율만큼 줄여 한 방향 기울기가 다른 자세와 섞이지 않게 한다.
 *   한 번에 튀지 않게 LEAN_TAU_MS로 살짝 부드럽게 한다.
 * - 접촉 불량: 순간 0인 값은 빼고(smoothFrames skipDropouts), 못 읽은 채널은 HOLD_MS까지 직전 값을 쓴다.
 */
export const AVATAR_GAIN = 12;
const DEADBAND = 0.015;
const SETTLE_SKIP_MS = 1000;
const SETTLE_MS = 3000;
const LEAN_TAU_MS = 200;
const HOLD_MS = 1500;
const DRIFT_TAU_MS = 60_000;

const NEUTRAL: PostureWeights = { P0: 1, P1: 0, P2: 0, P3: 0, P4: 0, P5: 0 };

type Balance = { lr: number; fb: number };

/** 채널 순서 값을 격자 행 우선으로 놓는다. 못 읽은 값(NaN)은 그대로 둔다 */
function rowMajor(grid: SensorGrid, norm: readonly number[]): number[] {
  const out = new Array<number>(grid.rows * grid.cols).fill(0);
  for (const s of grid.sensors) {
    if (s.channel !== null && s.row < grid.rows && s.col < grid.cols) out[s.row * grid.cols + s.col] = norm[s.channel] ?? 0;
  }
  return out;
}

function soft(d: number): number {
  return Math.min(1, AVATAR_GAIN * Math.sign(d) * Math.max(0, Math.abs(d) - DEADBAND));
}

/** 기준 대비 좌우(lr, + = 왼쪽이 무거움)·앞뒤(fb, + = 앞이 무거움) 변화를 자세 비율로 바꾼다 */
export function leanWeights(dlr: number, dfb: number): PostureWeights {
  let lr = soft(dlr);
  let fb = soft(dfb);
  const a = Math.abs(lr);
  const b = Math.abs(fb);
  if (a > b) fb *= b / a;
  else if (b > a) lr *= a / b;
  const w = { P0: 0, P1: Math.max(0, fb), P2: Math.max(0, -fb), P3: Math.max(0, lr), P4: Math.max(0, -lr), P5: 0 };
  const sum = w.P1 + w.P2 + w.P3 + w.P4;
  if (sum > 1) for (const k of ["P1", "P2", "P3", "P4"] as const) w[k] /= sum;
  w.P0 = Math.max(0, 1 - Math.min(1, sum));
  return w;
}

export class AvatarSignal {
  private last: number[] = [];
  private lastAt: number[] = [];
  private ref: Balance | null = null;
  private lean: Balance = { lr: 0, fb: 0 };
  private settle: { lr: number; fb: number; n: number; from: number; until: number } | null = null;
  private prevT: number | null = null;

  reset(): void {
    this.ref = null;
    this.settle = null;
    this.prevT = null;
  }

  /**
   * values: 행 우선 0~1, NaN = 이번에 못 읽음. t: frame 시각(ms).
   * 앉아 있지 않으면 기준을 버리고 null, 기준을 잡는 동안은 기준 자세(P0)를 돌려준다.
   */
  update(values: readonly number[], rows: number, cols: number, seated: boolean, t: number): PostureWeights | null {
    const v = this.fill(values, t);
    if (!seated) {
      this.reset();
      return null;
    }
    const { leftRight: lr, frontBack: fb } = pressureStats(v, rows, cols).balance;
    if (!this.ref) {
      if (!this.settle) this.settle = { lr: 0, fb: 0, n: 0, from: t + SETTLE_SKIP_MS, until: t + SETTLE_SKIP_MS + SETTLE_MS };
      const st = this.settle;
      if (t < st.from) return NEUTRAL;
      st.lr += lr;
      st.fb += fb;
      st.n += 1;
      if (t < st.until) return NEUTRAL;
      this.ref = { lr: st.lr / st.n, fb: st.fb / st.n };
      this.settle = null;
      this.lean = { lr: 0, fb: 0 };
      this.prevT = t;
    }
    const ref = this.ref;
    const dt = this.prevT === null ? 0 : Math.max(0, t - this.prevT);
    this.prevT = t;
    const a = 1 - Math.exp(-dt / DRIFT_TAU_MS);
    ref.lr += a * (lr - ref.lr);
    ref.fb += a * (fb - ref.fb);
    const b = 1 - Math.exp(-dt / LEAN_TAU_MS);
    this.lean.lr += b * (lr - ref.lr - this.lean.lr);
    this.lean.fb += b * (fb - ref.fb - this.lean.fb);
    return leanWeights(this.lean.lr, this.lean.fb);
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
 * 20Hz frame으로 아바타 자세 비율을 낸다(10Hz로 갱신). 꺼져 있거나 frame이 없거나 끊겼거나
 * 앉아 있지 않으면 null이다(그때는 1초 값으로 움직인다).
 */
export function useAvatarWeights(
  enabled: boolean,
  lastSecondT: number | null,
  grid: SensorGrid,
  seated: boolean,
): PostureWeights | null {
  const { frames } = useLiveFrames(enabled ? 100 : IDLE_INTERVAL_MS);
  const [signal] = useState(() => new AvatarSignal());
  return useMemo(() => {
    const last = frames.at(-1);
    if (!enabled || !last) return null;
    if (lastSecondT !== null && lastSecondT - last.t > STALE_MS) return null;
    const norm = smoothFrames(frames, FRAME_SMOOTH_MS, true);
    if (!norm) return null;
    return signal.update(rowMajor(grid, norm), grid.rows, grid.cols, seated, last.t);
  }, [enabled, frames, lastSecondT, grid, seated, signal]);
}
