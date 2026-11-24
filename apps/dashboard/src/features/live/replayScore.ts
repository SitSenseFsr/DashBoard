"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { SecondMessage } from "@/api/live/types";

export interface ReplayScore {
  /** 그 1초의 판단이 정답과 같았던 초 */
  hit: number;
  /** 정답이 있고 판단도 있었던 초 */
  total: number;
}

/**
 * 측정 CSV 재생 중에 "지금 참가자 × 지금 모델"로 몇 초를 맞혔는지 센다.
 * 참가자나 모델이 바뀌면 처음부터 다시 센다. 다수결로 확정한 자세가 아니라 그 1초의 판단(second.inference)을 정답과 비교한다.
 */
function createScore() {
  let key = "";
  let lastT = 0;
  let value: ReplayScore | null = null;
  const listeners = new Set<() => void>();
  return {
    push(s: SecondMessage) {
      if (s.t === lastT) return;
      lastT = s.t;
      const truth = s.replay?.posture;
      if (!s.replay) {
        if (value === null) return;
        value = null;
      } else {
        if (!truth || !s.inference) return;
        const k = `${s.replay.participant}|${s.inference.modelId}`;
        const prev = k === key && value ? value : { hit: 0, total: 0 };
        key = k;
        value = { hit: prev.hit + (s.inference.prediction === truth ? 1 : 0), total: prev.total + 1 };
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get: () => value,
  };
}

const store = createScore();

export function useReplayScore(lastSecond: SecondMessage | null): ReplayScore | null {
  useEffect(() => {
    if (lastSecond) store.push(lastSecond);
  }, [lastSecond]);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
