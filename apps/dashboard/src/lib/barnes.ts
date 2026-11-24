/**
 * 좌판 센서 값을 기상 객관분석의 Barnes 2회 패스로 격자에 보간한다.
 * apps/pressure-map(tools/heatmap/weather_interp.py)에서 비교한 방법 중 하나를
 * 이 앱의 코드로 다시 구현한 것이다. 기본값도 그쪽과 같다.
 *
 * - 좌표는 화면 기준 0~1이다. x는 왼쪽(0)에서 오른쪽(1), y는 위(0)에서 아래(1)다.
 *   센서 중심은 양쪽 모두 0.15~0.85를 같은 간격으로 나눈다(4개면 0.15, 0.383, 0.617, 0.85).
 * - 1회 패스: w = exp(-d^2 / kappa), kappa = 5.052 * (2 * dn / pi)^2 (Koch 외 1983).
 *   dn은 각 센서에서 가장 가까운 센서까지 거리의 평균이다.
 * - 2회 패스: 관측소 위치에서 직접 구한 잔차를 w = exp(-d^2 / (gamma * kappa))로 더한다.
 * - edge fade: 센서 사각형 바깥에서 좌판 테두리로 갈수록 코사인으로 줄여 테두리에서 0이 된다.
 * - 결과는 0~1로 자른다. 보간 값은 시각화용 추정치다.
 * - 격자에 센서가 없는 칸이 있으면(13개 배치, seeds/sensor_layout_seat13.json) cells로 센서가 있는 칸만 넘긴다.
 *   빈 칸은 보간에 쓰지 않는다. 빈 칸 값을 0으로 넣으면 센서 사이가 눌리지 않은 것처럼 파여 보인다.
 */

/** 격자 한 변의 칸 수. pressure-map은 48이지만 화면에서 칸을 알아보기 쉽게 24로 둔다 */
export const BARNES_GRID = 24;
export const BARNES_GAMMA = 0.3;
const SENSOR_MARGIN = 0.15;

/** 격자에서 센서가 있는 칸 [row, col] */
export type Cell = readonly [row: number, col: number];

/** 센서 배치에서 센서가 있는 칸. 배선되지 않은 자리(channel null)도 칸은 있다 */
export function gridCells(grid: { rows: number; cols: number; sensors: readonly { row: number; col: number }[] }): Cell[] {
  return grid.sensors
    .filter((s) => s.row < grid.rows && s.col < grid.cols)
    .map((s) => [s.row, s.col] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** rows×cols의 모든 칸 */
export function allCells(rows: number, cols: number): Cell[] {
  return Array.from({ length: rows * cols }, (_, i) => [Math.floor(i / cols), i % cols] as const);
}

/** 칸 목록이 같은지 비교하는 키(useMemo·useEffect 의존성) */
export function cellsKey(cells: readonly Cell[]): string {
  return cells.map(([r, c]) => `${r}.${c}`).join(",");
}

export interface BarnesKernel {
  rows: number;
  cols: number;
  /** 보간에 쓰는 칸(센서가 있는 칸) */
  cells: readonly Cell[];
  n: number;
  /** 격자 셀 중심 좌표(0~1). x와 y에 같이 쓴다 */
  axis: Float64Array;
  /** 1회 패스 격자 가중치 [격자점 * 센서 수 + 센서] */
  w1: Float64Array;
  /** 2회 패스 격자 가중치 */
  w2: Float64Array;
  /** 1회 패스 관측소 가중치 [센서 * 센서 수 + 센서] */
  wObs: Float64Array;
  /** 가장자리 감쇠 계수 [격자점] */
  fade: Float64Array;
}

/** 센서 중심 좌표. 0.15~0.85를 같은 간격으로 나눈다 */
export function sensorAxis(count: number): number[] {
  if (count <= 1) return [0.5];
  return Array.from({ length: count }, (_, i) => SENSOR_MARGIN + (i * (1 - 2 * SENSOR_MARGIN)) / (count - 1));
}

function fadeAxis(v: number, lo: number, hi: number): number {
  let t = 1;
  if (v < lo) t = lo > 0 ? v / lo : 1;
  else if (v > hi) t = hi < 1 ? (1 - v) / (1 - hi) : 1;
  t = Math.min(1, Math.max(0, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/**
 * rows×cols 센서 배치에 대한 가중치를 미리 계산한다. 배치가 같으면 다시 쓴다.
 * cells를 안 주면 모든 칸에 센서가 있다고 본다(4×4).
 */
export function makeBarnesKernel(
  rows: number,
  cols: number,
  cells: readonly Cell[] = allCells(rows, cols),
  n = BARNES_GRID,
  gamma = BARNES_GAMMA,
): BarnesKernel {
  const xs = sensorAxis(cols);
  const ys = sensorAxis(rows);
  const sx = cells.map(([, c]) => xs[c]);
  const sy = cells.map(([r]) => ys[r]);
  const m = sx.length;

  let nearestSum = 0;
  for (let i = 0; i < m; i++) {
    let best = Infinity;
    for (let j = 0; j < m; j++) {
      if (i === j) continue;
      best = Math.min(best, Math.hypot(sx[i] - sx[j], sy[i] - sy[j]));
    }
    nearestSum += Number.isFinite(best) ? best : 0;
  }
  const dn = m > 1 ? nearestSum / m : 1;
  const kappa = 5.052 * ((2 * dn) / Math.PI) ** 2;

  const axis = new Float64Array(n);
  for (let i = 0; i < n; i++) axis[i] = (i + 0.5) / n;

  const w1 = new Float64Array(n * n * m);
  const w2 = new Float64Array(n * n * m);
  const fade = new Float64Array(n * n);
  const [xLo, xHi] = m ? [Math.min(...sx), Math.max(...sx)] : [0, 1];
  const [yLo, yHi] = m ? [Math.min(...sy), Math.max(...sy)] : [0, 1];
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const g = py * n + px;
      for (let s = 0; s < m; s++) {
        const d2 = (axis[px] - sx[s]) ** 2 + (axis[py] - sy[s]) ** 2;
        w1[g * m + s] = Math.exp(-d2 / kappa);
        w2[g * m + s] = Math.exp(-d2 / (gamma * kappa));
      }
      fade[g] = fadeAxis(axis[px], xLo, xHi) * fadeAxis(axis[py], yLo, yHi);
    }
  }

  const wObs = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      wObs[i * m + j] = Math.exp(-((sx[i] - sx[j]) ** 2 + (sy[i] - sy[j]) ** 2) / kappa);
    }
  }

  return { rows, cols, cells, n, axis, w1, w2, wObs, fade };
}

function weightedMean(w: Float64Array, row: number, m: number, values: ArrayLike<number>): number {
  let num = 0;
  let den = 0;
  for (let s = 0; s < m; s++) {
    const k = w[row * m + s];
    num += k * values[s];
    den += k;
  }
  return den > 0 ? num / den : 0;
}

/**
 * matrix[row][col](0~1)을 n×n 격자로 보간한다. 결과는 [py * n + px], py=0이 화면 위다.
 * 센서가 있는 칸(kernel.cells)의 값만 쓴다. edge가 "fade"면 센서 사각형 바깥을 테두리로 갈수록 0으로 줄인다.
 */
export function barnesGrid(kernel: BarnesKernel, matrix: number[][], edge: "none" | "fade" = "fade"): Float32Array {
  const { cells, n, w1, w2, wObs, fade } = kernel;
  const m = cells.length;
  const values = new Float64Array(m);
  let lo = Infinity;
  let hi = -Infinity;
  cells.forEach(([r, c], i) => {
    const v = matrix[r]?.[c];
    const x = Number.isFinite(v) ? (v as number) : 0;
    values[i] = x;
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  });

  const out = new Float32Array(n * n);
  const constant = !(hi - lo >= 1e-12);
  const residual = new Float64Array(m);
  if (!constant) {
    for (let i = 0; i < m; i++) residual[i] = values[i] - weightedMean(wObs, i, m, values);
  }
  for (let g = 0; g < n * n; g++) {
    // 값이 모두 같으면(빈 의자 등) 어느 방법이든 상수다
    let z = constant ? (values[0] ?? 0) : weightedMean(w1, g, m, values) + weightedMean(w2, g, m, residual);
    if (edge === "fade") z *= fade[g];
    out[g] = Math.min(1, Math.max(0, z));
  }
  return out;
}
