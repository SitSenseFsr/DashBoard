import { useEffect, useSyncExternalStore } from "react";
import type { Balance, CenterOfPressure, PostureId, SecondMessage } from "@/api/live/types";
import { bucketOf, type PostureBucket } from "@/lib/accumulate";

/**
 * 최근 60분 기록. 서버의 기록 API가 생기기 전까지 브라우저가 연결된 동안 받은
 * second 메시지로만 만든다(새로고침하면 비어 있다). 리플레이도 이 기록을 쓴다.
 */
export const TIMELINE_WINDOW_MS = 60 * 60 * 1000;

export interface TimelineEntry {
  /** 1초 구간의 끝 시각(ms) */
  t: number;
  key: PostureBucket;
  alert: boolean;
  alertPosture: PostureId | null;
  seated: boolean;
  posture: PostureId | null;
  /** second.norm(채널 순서, 0~1) */
  norm: readonly number[];
  cop: CenterOfPressure | null;
  balance: Balance;
}

class TimelineStore {
  private items: TimelineEntry[] = [];
  private snapshot: readonly TimelineEntry[] = [];
  private readonly listeners = new Set<() => void>();

  push(s: SecondMessage) {
    const last = this.items[this.items.length - 1];
    if (last && s.t <= last.t) return;
    this.items.push({
      t: s.t,
      key: bucketOf(s),
      alert: s.alert?.active ?? false,
      alertPosture: s.alert?.postureId ?? null,
      seated: s.seated,
      posture: s.seated ? (s.posture?.id ?? null) : null,
      norm: s.norm,
      cop: s.cop,
      balance: s.balance,
    });
    const cutoff = s.t - TIMELINE_WINDOW_MS;
    let drop = 0;
    while (drop < this.items.length && this.items[drop].t < cutoff) drop++;
    if (drop) this.items.splice(0, drop);
    this.snapshot = this.items.slice();
    this.listeners.forEach((l) => l());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = () => this.snapshot;
}

const store = new TimelineStore();

export function useRecentTimeline(lastSecond: SecondMessage | null): readonly TimelineEntry[] {
  useEffect(() => {
    if (lastSecond) store.push(lastSecond);
  }, [lastSecond]);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** t 이하에서 가장 늦은 기록(이진 탐색). 없으면 첫 기록 */
export function entryAt(entries: readonly TimelineEntry[], t: number): TimelineEntry | null {
  if (!entries.length) return null;
  let lo = 0;
  let hi = entries.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (entries[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return entries[lo];
}
