import type { SecondMessage, SensorLayout } from "../types";

const ADC_MAX = 4095;
const EPS = 1e-6;

const round3 = (v: number) => Math.round(v * 1000) / 1000;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export type SecondBase = Omit<SecondMessage, "posture" | "alert" | "back">;

/**
 * mock 생성기 전용. 1초 동안 모은 프레임으로 second 메시지의 집계 필드를 만든다.
 * 식은 contracts/ws-live.md의 second 절을 그대로 따른다. 실제 서버에 붙으면 이 함수는 쓰지 않는다.
 */
export function aggregateSecond(
  frames: number[][],
  channelCount: number,
  layout: SensorLayout,
  totalMin: number,
  t: number,
): SecondBase {
  const n = frames.length;
  const med = Array.from({ length: channelCount }, (_, k) =>
    n === 0 ? 0 : Math.round(median(frames.map((f) => f[k] ?? 0))),
  );
  const norm = med.map((m) => round3(m / ADC_MAX));
  const total = round3(norm.reduce((a, b) => a + b, 0));
  const seated = n > 0 && total >= totalMin;

  const { rows, cols, sensors } = layout.seat;
  let w = 0;
  let wx = 0;
  let wy = 0;
  let sL = 0;
  let sR = 0;
  let sF = 0;
  let sB = 0;
  for (const s of sensors) {
    if (s.channel === null) continue;
    const v = norm[s.channel] ?? 0;
    w += v;
    wx += v * s.col;
    wy += v * s.row;
    // 홀수 격자의 가운데 열·줄은 어느 쪽에도 넣지 않는다(posture-server sensors/layout.py와 같다)
    if (s.col < (cols - 1) / 2) sL += v;
    else if (s.col > (cols - 1) / 2) sR += v;
    if (s.row < (rows - 1) / 2) sF += v;
    else if (s.row > (rows - 1) / 2) sB += v;
  }

  const cop =
    seated && w > 0
      ? {
          x: round3(((wx / w) / (cols - 1)) * 2 - 1),
          y: round3(((wy / w) / (rows - 1)) * 2 - 1),
        }
      : null;

  return {
    type: "second",
    t,
    frames: n,
    median: med,
    norm,
    total,
    seated,
    cop,
    balance: {
      leftRight: round3((sL - sR) / (sL + sR + EPS)),
      frontBack: round3((sF - sB) / (sF + sB + EPS)),
    },
  };
}
