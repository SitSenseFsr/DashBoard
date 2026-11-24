/**
 * 실험: 좌판 센서 값에 좌우 가우시안 두 개(좌골 두 개)를 맞춰 격자로 그린다.
 *
 * 센서 간격(약 11 cm)이 좌골 간격(12~13 cm)과 비슷해서, Barnes 보간은 두 봉우리 사이를
 * 하나의 능선으로 잇는다. 여기서는 "봉우리가 두 개"라는 가정을 넣어 곡면을 만든다.
 * 따라서 이 곡면은 잰 값이 아니라 가정이 섞인 추정이다. 화면에도 그렇게 밝힌다.
 *
 * 모델: f(x, y) = aL * g(x - (0.5 - h), y - cy) + aR * g(x - (0.5 + h), y - cy)
 *       g(dx, dy) = exp(-(dx² + dy²) / (2σ²))
 * - 좌표는 barnes.ts와 같다(0~1, x는 왼쪽 → 오른쪽, y는 위(앞) → 아래(뒤)).
 * - h(좌골 사이 거리의 절반)는 고정한다. 센서 16개로는 h와 σ를 따로 알 수 없기 때문이다.
 * - 세기 aL, aR은 선형 최소제곱(음수 불가)으로, cy와 σ는 격자 탐색으로 정한다.
 */
import { allCells, BARNES_GRID, type Cell, sensorAxis } from "./barnes";

/** 좌판 폭 40 cm, 좌골 간격 12.5 cm라는 가정(#32)에서 나온 값: 6.25 / 40 */
export const BONE_HALF_GAP = 0.156;

const CY_RANGE = [0.2, 0.8] as const;
const CY_STEP = 0.02;
const SIGMA_RANGE = [0.06, 0.24] as const;
const SIGMA_STEP = 0.01;

export interface IschialFit {
  /** 왼쪽·오른쪽 봉우리 높이(norm 단위) */
  left: number;
  right: number;
  /** 봉우리의 앞뒤 위치(0 = 앞, 1 = 뒤)와 폭 */
  cy: number;
  sigma: number;
  /** 센서 위치에서 모델과 실제 값의 차이(평균제곱근). 클수록 두 봉우리 가정이 안 맞는다 */
  rmse: number;
  /** n×n 격자, [py * n + px], py = 0이 앞 */
  field: Float32Array;
}

function bump(dx: number, dy: number, sigma: number): number {
  return Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
}

/** 두 봉우리 높이를 음수 없이 최소제곱으로 구한다 */
function solveHeights(
  gl: number[],
  gr: number[],
  v: number[],
): [number, number] {
  let ll = 0;
  let lr = 0;
  let rr = 0;
  let lv = 0;
  let rv = 0;
  for (let i = 0; i < v.length; i++) {
    ll += gl[i] * gl[i];
    lr += gl[i] * gr[i];
    rr += gr[i] * gr[i];
    lv += gl[i] * v[i];
    rv += gr[i] * v[i];
  }
  const det = ll * rr - lr * lr;
  if (det > 1e-12) {
    const a = (lv * rr - rv * lr) / det;
    const b = (rv * ll - lv * lr) / det;
    if (a >= 0 && b >= 0) return [a, b];
  }
  // 한쪽이 음수가 되면 그쪽을 0으로 두고 다른 쪽만 맞춘다
  const onlyL = ll > 1e-12 ? Math.max(0, lv / ll) : 0;
  const onlyR = rr > 1e-12 ? Math.max(0, rv / rr) : 0;
  const errL = sumSq(v, gl, onlyL, gr, 0);
  const errR = sumSq(v, gl, 0, gr, onlyR);
  return errL <= errR ? [onlyL, 0] : [0, onlyR];
}

function sumSq(
  v: number[],
  gl: number[],
  a: number,
  gr: number[],
  b: number,
): number {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += (v[i] - a * gl[i] - b * gr[i]) ** 2;
  return s;
}

/**
 * matrix[row][col](0~1)에 두 봉우리 모델을 맞춘다. 센서가 없으면 null.
 * cells를 주면 센서가 있는 칸만 쓴다(13개 배치처럼 빈 칸이 있는 격자).
 */
export function fitIschial(
  matrix: number[][],
  n = BARNES_GRID,
  halfGap = BONE_HALF_GAP,
  cells?: readonly Cell[],
): IschialFit | null {
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  if (!rows || !cols) return null;
  const used = cells ?? allCells(rows, cols);
  if (!used.length) return null;

  const xs = sensorAxis(cols);
  const ys = sensorAxis(rows);
  const px = used.map(([, c]) => xs[c]);
  const py = used.map(([r]) => ys[r]);
  const v = used.map(([r, c]) => {
    const x = matrix[r]?.[c];
    return Number.isFinite(x) ? (x as number) : 0;
  });

  const xl = 0.5 - halfGap;
  const xr = 0.5 + halfGap;
  let best: {
    left: number;
    right: number;
    cy: number;
    sigma: number;
    err: number;
  } | null = null;
  for (let cy = CY_RANGE[0]; cy <= CY_RANGE[1] + 1e-9; cy += CY_STEP) {
    for (
      let sigma = SIGMA_RANGE[0];
      sigma <= SIGMA_RANGE[1] + 1e-9;
      sigma += SIGMA_STEP
    ) {
      const gl = px.map((x, i) => bump(x - xl, py[i] - cy, sigma));
      const gr = px.map((x, i) => bump(x - xr, py[i] - cy, sigma));
      const [left, right] = solveHeights(gl, gr, v);
      const err = sumSq(v, gl, left, gr, right);
      if (!best || err < best.err) best = { left, right, cy, sigma, err };
    }
  }
  if (!best) return null;

  const field = new Float32Array(n * n);
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const x = (gx + 0.5) / n;
      const y = (gy + 0.5) / n;
      field[gy * n + gx] =
        best.left * bump(x - xl, y - best.cy, best.sigma) +
        best.right * bump(x - xr, y - best.cy, best.sigma);
    }
  }
  return {
    left: best.left,
    right: best.right,
    cy: best.cy,
    sigma: best.sigma,
    rmse: Math.sqrt(best.err / v.length),
    field,
  };
}
