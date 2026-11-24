import { useMemo } from "react";
import { useLiveFrames } from "@/api/live";
import type { FrameMessage } from "@/api/live/types";

/**
 * 압력 지도와 아바타를 1초 중앙값(second) 대신 20Hz frame으로 그린다(#36).
 *
 * - 표시만 바꾼다. 자세 판단, 알림, 저장, 균형 수치는 그대로 서버의 1초 집계(second)를 쓴다.
 * - frame.raw를 0~1로 바꾸고(second.norm과 같은 raw / 4095), 최근 프레임을 지수 가중 평균해 떨림을 줄인다.
 * - frame이 끊기면(마지막 second보다 1.5초 넘게 오래되면) second 값으로 돌아간다.
 */

/** 평활 시간 상수(ms). 20Hz에서 최근 3~5프레임이 무게의 대부분을 차지한다 */
export const FRAME_SMOOTH_MS = 100;
/** 이보다 오래된 프레임은 섞지 않는다(ms) */
const WINDOW_MS = 400;
/** 마지막 frame이 마지막 second보다 이만큼 넘게 오래되면 frame이 끊긴 것으로 본다(ms) */
export const STALE_MS = 1500;
/** 꺼져 있을 때 frame 구독을 거의 멈추는 갱신 간격(ms) */
export const IDLE_INTERVAL_MS = 60_000;
const ADC_MAX = 4095;
/** 눌렸다고 보는 원시값(서버 sensors/dropout.py LOADED_MIN과 같다) */
const PRESSED_MIN = 50;

/**
 * 최근 프레임의 지수 가중 평균을 0~1로 바꾼 값(채널 순서). 프레임이 없으면 null.
 * skipDropouts면 채널마다 0(접촉이 순간 끊긴 값)을 빼고 평균하고, 창 안에 눌린 값이 하나도 없으면 NaN이다.
 */
export function smoothFrames(
  frames: readonly FrameMessage[],
  tauMs = FRAME_SMOOTH_MS,
  skipDropouts = false,
): number[] | null {
  const last = frames.at(-1);
  if (!last || last.raw.length === 0) return null;
  const n = last.raw.length;
  const sum = new Array<number>(n).fill(0);
  const weight = new Array<number>(n).fill(0);
  let any = false;
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    const age = last.t - f.t;
    if (age > WINDOW_MS) break;
    if (age < 0 || f.raw.length !== n) continue;
    const w = Math.exp(-age / tauMs);
    any = true;
    for (let k = 0; k < n; k++) {
      if (skipDropouts && f.raw[k] <= PRESSED_MIN) continue;
      sum[k] += w * f.raw[k];
      weight[k] += w;
    }
  }
  if (!any) return null;
  return sum.map((v, k) => {
    if (weight[k] <= 0) return skipDropouts ? Number.NaN : 0;
    return Math.min(1, Math.max(0, v / weight[k] / ADC_MAX));
  });
}

/**
 * 표시용 정규화 값(채널 순서). enabled가 아니거나 frame이 없거나 끊겼으면 null을 돌려준다.
 * 이 훅을 쓰는 컴포넌트만 10Hz로 다시 그린다.
 */
export function useFrameNorm(enabled: boolean, lastSecondT: number | null): number[] | null {
  const { frames } = useLiveFrames(enabled ? 100 : IDLE_INTERVAL_MS);
  return useMemo(() => {
    if (!enabled) return null;
    const last = frames.at(-1);
    if (!last) return null;
    if (lastSecondT !== null && lastSecondT - last.t > STALE_MS) return null;
    return smoothFrames(frames);
  }, [enabled, frames, lastSecondT]);
}
