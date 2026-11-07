/**
 * 압력 색 척도(Velostat 압력 매트릭스처럼): 낮음 파랑 → 하늘 → 청록 → 노랑 → 주황 → 높음 빨강.
 * 입력은 0~1(norm). 범위를 벗어나면 잘라 쓴다.
 */
export const HEAT_STOPS: ReadonlyArray<readonly [number, readonly [number, number, number]]> = [
  [0, [0x2b, 0x3f, 0xc4]],
  [0.25, [0x2f, 0x8f, 0xea]],
  [0.45, [0x3c, 0xc7, 0xb0]],
  [0.65, [0xf2, 0xd2, 0x3a]],
  [0.82, [0xf5, 0x87, 0x2a]],
  [1, [0xe5, 0x48, 0x4d]],
];

export function heatRgb(value: number): [number, number, number] {
  const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const [p1, c1] = HEAT_STOPS[i];
    if (v <= p1) {
      const [p0, c0] = HEAT_STOPS[i - 1];
      const k = (v - p0) / (p1 - p0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k)) as [number, number, number];
    }
  }
  return [...HEAT_STOPS[HEAT_STOPS.length - 1][1]] as [number, number, number];
}

export function heatColor(value: number): string {
  const [r, g, b] = heatRgb(value);
  return `rgb(${r} ${g} ${b})`;
}

/** 칸 안 글자 색. 밝은 칸이면 진한 글자, 어두운 칸이면 흰 글자 */
export function heatTextColor(value: number): string {
  const [r, g, b] = heatRgb(value);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.6 ? "#0F172A" : "#FFFFFF";
}

export const HEAT_GRADIENT_CSS = `linear-gradient(90deg, ${HEAT_STOPS.map(
  ([p, [r, g, b]]) => `rgb(${r} ${g} ${b}) ${p * 100}%`,
).join(", ")})`;
