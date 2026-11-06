import type { LiveSource } from "./source";
import { LIVE_MESSAGE_TYPES, type LiveMessage } from "./types";

const BACKOFF_MIN_MS = 500;
const BACKOFF_MAX_MS = 5000;

/** 텍스트 프레임 하나를 메시지로 바꾼다. 모르는 type이나 깨진 JSON이면 null */
export function parseLiveMessage(data: unknown): LiveMessage | null {
  if (typeof data !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const type = (parsed as { type?: unknown }).type;
  if (typeof type !== "string" || !LIVE_MESSAGE_TYPES.has(type as LiveMessage["type"])) {
    return null;
  }
  return parsed as LiveMessage;
}

/**
 * posture-server의 /ws/live에 붙는 클라이언트. 끊기면 0.5초부터 두 배씩, 최대 5초 간격으로 다시 붙는다.
 * 서버로 보내는 메시지는 없다(명세상 서버 → 클라이언트 단방향).
 */
export function wsSource(url: string): LiveSource {
  return {
    kind: "ws",
    url,
    start({ onMessage, onConnection }) {
      let socket: WebSocket | null = null;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let backoff = BACKOFF_MIN_MS;
      let stopped = false;

      const connect = () => {
        if (stopped) return;
        onConnection("connecting");
        try {
          socket = new WebSocket(url);
        } catch {
          scheduleRetry();
          return;
        }
        socket.onopen = () => {
          backoff = BACKOFF_MIN_MS;
          onConnection("open");
        };
        socket.onmessage = (event) => {
          const message = parseLiveMessage(event.data);
          if (message) onMessage(message);
        };
        socket.onclose = () => {
          socket = null;
          if (stopped) return;
          onConnection("closed");
          scheduleRetry();
        };
        // onerror 뒤에는 항상 onclose가 온다. 재연결은 onclose에서만 한다.
        socket.onerror = () => {};
      };

      const scheduleRetry = () => {
        if (stopped || retryTimer) return;
        const delay = backoff;
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          connect();
        }, delay);
      };

      connect();

      return () => {
        stopped = true;
        if (retryTimer) clearTimeout(retryTimer);
        if (socket) {
          socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
          socket.close();
          socket = null;
        }
        onConnection("closed");
      };
    },
  };
}
