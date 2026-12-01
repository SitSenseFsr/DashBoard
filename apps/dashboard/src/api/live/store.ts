import { addSecond, emptySessionStats, type SessionStats } from "@/lib/accumulate";
import { withSerialSeatWiring } from "./seatWiring";
import type { ConnectionState, DataSource, LiveSource } from "./source";
import type {
  CalibrationMessage,
  FrameMessage,
  HelloMessage,
  LiveMessage,
  SecondMessage,
  StatusMessage,
} from "./types";
import { legCrossSide } from "./types";

export const SECONDS_CAPACITY = 600;
export const FRAMES_CAPACITY = 100;
/** 화면 갱신 주기. 20Hz 프레임을 10Hz로 묶어서 알린다 */
const FLUSH_INTERVAL_MS = 100;

/** 1초 이하로 바뀌는 값. 대부분의 화면은 이것만 구독한다 */
export interface LiveSecondsSnapshot {
  source: DataSource;
  /** ws 주소. mock이면 "mock" */
  url: string;
  connection: ConnectionState;
  hello: HelloMessage | null;
  status: StatusMessage | null;
  lastSecond: SecondMessage | null;
  /** 마지막 calibration 메시지. 이 연결에서 Calibration이 없었으면 null */
  calibration: CalibrationMessage | null;
  /** 최근 600개, 오래된 것부터 */
  seconds: readonly SecondMessage[];
  /** 연결 이후 세션 통계(src/lib/accumulate.ts) */
  session: SessionStats;
}

/** 프레임 단위로 바뀌는 값. 최대 10Hz로 알린다 */
export interface LiveFramesSnapshot {
  lastFrame: FrameMessage | null;
  /** 최근 100개, 오래된 것부터 */
  frames: readonly FrameMessage[];
}

export const INITIAL_SECONDS_SNAPSHOT: LiveSecondsSnapshot = {
  source: "mock",
  url: "mock",
  connection: "connecting",
  hello: null,
  status: null,
  lastSecond: null,
  calibration: null,
  seconds: [],
  session: emptySessionStats(),
};

export const INITIAL_FRAMES_SNAPSHOT: LiveFramesSnapshot = { lastFrame: null, frames: [] };

type Listener = () => void;

function pushCapped<T>(buf: T[], item: T, cap: number) {
  buf.push(item);
  if (buf.length > cap) buf.splice(0, buf.length - cap);
}

/**
 * 메시지를 받아 링 버퍼에 쌓고, 정해진 주기로만 React에 알리는 저장소.
 * React 밖에 두어 20Hz 메시지가 트리 전체를 다시 그리지 않게 한다.
 */
export class LiveStore {
  private secondsSnap = INITIAL_SECONDS_SNAPSHOT;
  private framesSnap = INITIAL_FRAMES_SNAPSHOT;
  private readonly secondsListeners = new Set<Listener>();
  private readonly framesListeners = new Set<Listener>();

  private work = { ...INITIAL_SECONDS_SNAPSHOT };
  private secondsBuf: SecondMessage[] = [];
  private framesBuf: FrameMessage[] = [];
  private lastFrame: FrameMessage | null = null;
  private dirtySeconds = false;
  private dirtyFrames = false;
  private generation = 0;

  getSeconds = (): LiveSecondsSnapshot => this.secondsSnap;
  getFrames = (): LiveFramesSnapshot => this.framesSnap;

  subscribeSeconds = (listener: Listener): (() => void) => {
    this.secondsListeners.add(listener);
    return () => this.secondsListeners.delete(listener);
  };

  subscribeFrames = (listener: Listener): (() => void) => {
    this.framesListeners.add(listener);
    return () => this.framesListeners.delete(listener);
  };

  /** 공급원을 바꾼다. 버퍼는 비운다. 돌려준 함수를 부르면 연결을 끊는다 */
  connect(source: LiveSource): () => void {
    const gen = ++this.generation;
    this.work = {
      ...INITIAL_SECONDS_SNAPSHOT,
      source: source.kind,
      url: source.url,
      session: emptySessionStats(),
    };
    this.secondsBuf = [];
    this.framesBuf = [];
    this.lastFrame = null;
    this.dirtySeconds = true;
    this.dirtyFrames = true;
    this.flush();

    const stop = source.start({
      onMessage: (message) => {
        if (gen === this.generation) this.handle(message);
      },
      onConnection: (state) => {
        if (gen !== this.generation) return;
        this.work.connection = state;
        this.dirtySeconds = true;
      },
    });
    const timer = setInterval(() => this.flush(), FLUSH_INTERVAL_MS);

    return () => {
      clearInterval(timer);
      stop();
    };
  }

  private handle(message: LiveMessage) {
    switch (message.type) {
      case "hello":
        // 실제 방석은 서버 배치와 배선 순서가 달라 화면용 배치로 바꿔 둔다(seatWiring.ts)
        this.work.hello = withSerialSeatWiring(message);
        this.dirtySeconds = true;
        break;
      case "status":
        this.work.status = message;
        this.dirtySeconds = true;
        break;
      case "second": {
        const second = splitLegCross(message);
        this.work.lastSecond = second;
        this.work.session = addSecond(this.work.session, second);
        pushCapped(this.secondsBuf, second, SECONDS_CAPACITY);
        this.dirtySeconds = true;
        break;
      }
      case "calibration":
        this.work.calibration = message;
        this.dirtySeconds = true;
        break;
      case "frame":
        this.lastFrame = message;
        pushCapped(this.framesBuf, message, FRAMES_CAPACITY);
        this.dirtyFrames = true;
        break;
    }
  }

  private flush() {
    if (this.dirtySeconds) {
      this.dirtySeconds = false;
      this.secondsSnap = { ...this.work, seconds: this.secondsBuf.slice() };
      this.secondsListeners.forEach((l) => l());
    }
    if (this.dirtyFrames) {
      this.dirtyFrames = false;
      this.framesSnap = { lastFrame: this.lastFrame, frames: this.framesBuf.slice() };
      this.framesListeners.forEach((l) => l());
    }
  }
}

/** 서버가 다리 꼬기(XR/XL)로 확정한 자세·알림을 P0 + legCross로 바꾼다. 화면은 자세와 다리 꼬기를 따로 그린다 */
export function splitLegCross(s: SecondMessage): SecondMessage {
  const postureSide = legCrossSide(s.posture?.id);
  const alertSide = legCrossSide(s.alert?.postureId);
  if (!postureSide && !alertSide) return s;
  return {
    ...s,
    posture: s.posture && postureSide ? { ...s.posture, id: "P0", legCross: postureSide } : s.posture,
    alert: s.alert && alertSide ? { ...s.alert, postureId: "P0", legCross: alertSide } : s.alert,
  };
}
