import type { DataSource } from "@/lib/settings";
import type { LiveMessage } from "./types";

export type { DataSource };
export type ConnectionState = "connecting" | "open" | "closed";

export interface LiveSourceHandlers {
  onMessage: (message: LiveMessage) => void;
  onConnection: (state: ConnectionState) => void;
}

/**
 * 실시간 메시지 공급원. wsSource와 mockSource가 같은 인터페이스를 따른다.
 * start()는 정리 함수를 돌려준다.
 */
export interface LiveSource {
  kind: DataSource;
  /** 화면에 보여 줄 주소. mock이면 "mock" */
  url: string;
  start(handlers: LiveSourceHandlers): () => void;
}
