import { useEffect, useSyncExternalStore } from "react";
import type { SecondMessage } from "@/api/live/types";
import { bucketOf, type PostureBucket } from "@/lib/accumulate";

/**
 * 최근 60분 자세 기록. 서버의 기록 API가 생기기 전까지 브라우저가 연결된 동안 받은
 * second 메시지로만 만든다(새로고침하면 비어 있다).
 */
export const TIMELINE_WINDOW_MS = 60 * 60 * 1000;

export interface TimelineEntry {
  t: number;
  key: PostureBucket;
  alert: boolean;
}

class TimelineStore {
  private items: TimelineEntry[] = [];
  private snapshot: readonly TimelineEntry[] = [];
  private readonly listeners = new Set<() => void>();

  push(second: SecondMessage) {
    const last = this.items[this.items.length - 1];
    if (last && second.t <= last.t) return;
    this.items.push({ t: second.t, key: bucketOf(second), alert: second.alert?.active ?? false });
    const cutoff = second.t - TIMELINE_WINDOW_MS;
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
