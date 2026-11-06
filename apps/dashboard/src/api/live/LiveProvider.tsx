"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useSettings } from "@/lib/settings";
import { mockSource } from "./mock/mockSource";
import {
  INITIAL_FRAMES_SNAPSHOT,
  INITIAL_SECONDS_SNAPSHOT,
  LiveStore,
  type LiveFramesSnapshot,
  type LiveSecondsSnapshot,
} from "./store";
import { wsSource } from "./wsSource";

const LiveContext = createContext<LiveStore | null>(null);

/**
 * 루트 레이아웃에 한 번 둔다. 모든 페이지가 같은 스트림을 공유한다.
 * 설정(src/lib/settings.ts)의 dataSource와 wsUrl이 바뀌면 공급원을 바꿔 다시 붙는다.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [settings] = useSettings();
  const [store] = useState(() => new LiveStore());

  useEffect(() => {
    const source = settings.dataSource === "ws" ? wsSource(settings.wsUrl) : mockSource();
    return store.connect(source);
  }, [store, settings.dataSource, settings.wsUrl]);

  return <LiveContext value={store}>{children}</LiveContext>;
}

function useLiveStore(): LiveStore {
  const store = useContext(LiveContext);
  if (!store) throw new Error("LiveProvider 안에서만 쓸 수 있다");
  return store;
}

const serverSeconds = () => INITIAL_SECONDS_SNAPSHOT;
const serverFrames = () => INITIAL_FRAMES_SNAPSHOT;

/** hello, status, second, 연결 상태, 세션 통계. 1초에 몇 번만 바뀐다 */
export function useLiveSeconds(): LiveSecondsSnapshot {
  const store = useLiveStore();
  return useSyncExternalStore(store.subscribeSeconds, store.getSeconds, serverSeconds);
}

/**
 * 최근 frame. 기본 10Hz로 갱신되고, intervalMs를 크게 주면 그보다 드물게 다시 그린다
 * (예: 원시값 표는 200ms = 5Hz).
 */
export function useLiveFrames(intervalMs = 100): LiveFramesSnapshot {
  const store = useLiveStore();
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (intervalMs <= 100) return store.subscribeFrames(onChange);
      let last = 0;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const unsubscribe = store.subscribeFrames(() => {
        const now = performance.now();
        if (now - last >= intervalMs) {
          last = now;
          onChange();
        } else if (!timer) {
          timer = setTimeout(() => {
            timer = null;
            last = performance.now();
            onChange();
          }, intervalMs - (now - last));
        }
      });
      return () => {
        unsubscribe();
        if (timer) clearTimeout(timer);
      };
    },
    [store, intervalMs],
  );
  return useSyncExternalStore(subscribe, store.getFrames, serverFrames);
}

export type LiveStream = LiveSecondsSnapshot & LiveFramesSnapshot;

/** 전체 스트림. 프레임마다(10Hz) 다시 그리므로, 프레임이 필요 없으면 useLiveSeconds()를 쓴다 */
export function useLiveStream(): LiveStream {
  const seconds = useLiveSeconds();
  const frames = useLiveFrames();
  return useMemo(() => ({ ...seconds, ...frames }), [seconds, frames]);
}
