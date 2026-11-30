import type { LiveSource } from "../source";
import {
  POSTURE_LABELS,
  type AlertState,
  type HelloMessage,
  type PostureResult,
  type SecondMessage,
} from "../types";
import { aggregateSecond } from "./aggregate";
import { MOCK_CHANNEL_COUNT, MOCK_SENSOR_LAYOUT } from "./sensorLayout";
import { SitterSimulator } from "./simulator";

const FRAME_INTERVAL_MS = 50;
const SECOND_MS = 1000;
const STATUS_INTERVAL_MS = 5000;
const CHANNELS = MOCK_CHANNEL_COUNT;
const TOTAL_MIN = 0.6;
const ALERT_THRESHOLD_MS = 30_000;
/** 가끔 프레임을 빠뜨려 frameHz가 20보다 조금 낮게 보이게 한다 */
const DROP_RATE = 0.01;

export interface MockSourceOptions {
  /** 연결 직후 과거 몇 초를 한 번에 채울지. 화면이 처음부터 비어 보이지 않게 한다 */
  backfillSeconds?: number;
}

/**
 * 브라우저 안 mock 생성기. posture-server가 보내는 것과 같은 형식(contracts/ws-live.md)으로
 * hello, status(5초마다), frame(20Hz), second(1초마다)를 만든다.
 * 서버에 아직 없는 posture와 alert도 채워서 화면 전체를 확인할 수 있게 한다. back은 null.
 */
export function mockSource({ backfillSeconds = 600 }: MockSourceOptions = {}): LiveSource {
  return {
    kind: "mock",
    url: "mock",
    start({ onMessage, onConnection }) {
      const sim = new SitterSimulator();
      let seq = 0;
      let pending: number[][] = [];
      const sentAt: number[] = [];
      let deviationMs = 0;
      let alert: AlertState = { active: false, sinceMs: null, postureId: null };
      let liveSince = Date.now();
      // 일어서거나 앉는 동안 압력이 남아 있으면 직전 자세를 그대로 보낸다.
      let lastPosture = sim.posture ?? "P0";

      const hello: HelloMessage = {
        type: "hello",
        serverVersion: "0.1.0",
        source: "mock",
        channelCount: CHANNELS,
        frameHz: 1000 / FRAME_INTERVAL_MS,
        layout: MOCK_SENSOR_LAYOUT,
        seated: { totalMin: TOTAL_MIN },
        alert: { thresholdMs: ALERT_THRESHOLD_MS },
      };

      const buildSecond = (frames: number[][], t: number, elapsedMs: number): SecondMessage => {
        const base = aggregateSecond(frames, CHANNELS, MOCK_SENSOR_LAYOUT, TOTAL_MIN, t);
        if (sim.posture) lastPosture = sim.posture;
        const id = base.seated ? (sim.posture ?? lastPosture) : null;
        let posture: PostureResult | null = null;
        if (id) {
          deviationMs = id === "P0" ? 0 : deviationMs + elapsedMs;
          posture = { id, label: POSTURE_LABELS[id], deviationMs };
        } else {
          deviationMs = 0;
        }
        if (deviationMs >= ALERT_THRESHOLD_MS) {
          if (!alert.active) alert = { active: true, sinceMs: t, postureId: id };
        } else if (alert.active) {
          alert = { active: false, sinceMs: null, postureId: null };
        }
        return { ...base, back: null, posture, alert: { ...alert } };
      };

      const emitStatus = () => {
        const now = Date.now();
        while (sentAt.length && now - sentAt[0] > STATUS_INTERVAL_MS) sentAt.shift();
        const last = sentAt.at(-1);
        const windowS = Math.min(STATUS_INTERVAL_MS, Math.max(now - liveSince, 1)) / 1000;
        onMessage({
          type: "status",
          t: now,
          serial: "connected",
          port: "mock",
          frameHz: Math.round((sentAt.length / windowS) * 10) / 10,
          lastFrameAgoMs: last === undefined ? null : now - last,
        });
      };

      const tickFrame = () => {
        sim.step(FRAME_INTERVAL_MS);
        if (Math.random() < DROP_RATE) return;
        const raw = sim.sample();
        const t = Date.now();
        pending.push(raw);
        sentAt.push(t);
        seq += 1;
        onMessage({ type: "frame", t, seq, raw });
      };

      const tickSecond = () => {
        const frames = pending;
        pending = [];
        onMessage(buildSecond(frames, Date.now(), SECOND_MS));
      };

      onConnection("connecting");
      const startTimer = setTimeout(() => {
        onConnection("open");
        onMessage(hello);

        // 과거 backfillSeconds초를 미리 시뮬레이션해 second만 보낸다(frame은 보내지 않는다).
        const now = Date.now();
        for (let i = backfillSeconds; i >= 1; i--) {
          const frames: number[][] = [];
          for (let f = 0; f < SECOND_MS / FRAME_INTERVAL_MS; f++) {
            sim.step(FRAME_INTERVAL_MS);
            frames.push(sim.sample());
          }
          onMessage(buildSecond(frames, now - i * SECOND_MS, SECOND_MS));
        }
        // 백필이 끝난 뒤 실시간 데모는 바른 자세(P0)에서 기준을 잡고 각 자세를 순서대로 천천히 순환한다.
        sim.startDemoCycle();
        deviationMs = 0;
        alert = { active: false, sinceMs: null, postureId: null };
        lastPosture = "P0";
        sentAt.length = 0;
        liveSince = Date.now();
        emitStatus();
      }, 0);
      const firstStatusTimer = setTimeout(emitStatus, SECOND_MS);

      const frameTimer = setInterval(tickFrame, FRAME_INTERVAL_MS);
      const secondTimer = setInterval(tickSecond, SECOND_MS);
      const statusTimer = setInterval(emitStatus, STATUS_INTERVAL_MS);

      return () => {
        clearTimeout(startTimer);
        clearTimeout(firstStatusTimer);
        clearInterval(frameTimer);
        clearInterval(secondTimer);
        clearInterval(statusTimer);
        onConnection("closed");
      };
    },
  };
}
