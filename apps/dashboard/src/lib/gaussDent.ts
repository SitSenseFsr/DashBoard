/**
 * 3D 그래프용 곡면: 센서 자리마다 가우시안 하나를 그 센서 값 깊이로 찍는다.
 * Barnes 보간은 센서 사이를 메워 좌판 전체가 한 판으로 내려앉아 보이지만,
 * 이 곡면은 센서마다 오목한 자국이 따로 생기고 센서 사이와 테두리는 0(안 눌림)으로 돌아온다.
 *
 * - 좌표는 barnes.ts와 같다(0~1, 센서 중심은 sensorAxis). 결과는 [py * n + px], py=0이 화면 위다.
 * - 한 점의 값은 1 - Π(1 - v_i·g_i)로 합친다. 자국이 겹쳐도 1을 넘지 않고, 하나만 있으면 그 자국 그대로다.
 * - sigma는 센서 간격(5열이면 0.175)의 절반쯤으로 두어 자국이 종 모양으로 보이되 이웃과 한 덩어리로 붙지 않게 한다.
 */
import { sensorAxis, type Cell } from "./barnes";

export const DENT_SIGMA = 0.085;
/** Barnes 지도(24)보다 촘촘하게 두어 자국 바닥이 뾰족하게 꺾이지 않고 종 모양으로 보이게 한다 */
export const DENT_GRID = 40;

export function gaussDentGrid(
  matrix: number[][],
  rows: number,
  cols: number,
  cells: readonly Cell[],
  n = DENT_GRID,
  sigma = DENT_SIGMA,
): Float32Array {
  const xs = sensorAxis(cols);
  const ys = sensorAxis(rows);
  const dents = cells
    .map(([r, c]) => {
      const v = matrix[r]?.[c];
      return { x: xs[c], y: ys[r], v: Number.isFinite(v) ? Math.min(1, Math.max(0, v as number)) : 0 };
    })
    .filter((d) => d.v > 0);
  const inv = 1 / (2 * sigma * sigma);
  const out = new Float32Array(n * n);
  for (let py = 0; py < n; py++) {
    const gy = (py + 0.5) / n;
    for (let px = 0; px < n; px++) {
      const gx = (px + 0.5) / n;
      let rest = 1;
      for (const d of dents) {
        const dx = gx - d.x;
        const dy = gy - d.y;
        rest *= 1 - d.v * Math.exp(-(dx * dx + dy * dy) * inv);
      }
      out[py * n + px] = 1 - rest;
    }
  }
  return out;
}
