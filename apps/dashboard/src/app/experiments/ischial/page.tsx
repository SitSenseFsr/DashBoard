"use client";

import { useMemo } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { toMatrix } from "@/components/charts/PressureHeatmap";
import { barnesGrid, cellsKey, gridCells, makeBarnesKernel, sensorAxis } from "@/lib/barnes";
import { BONE_HALF_GAP, fitIschial } from "@/lib/ischialFit";
import {
  HeightField3D,
  type SamplePoint,
} from "@/components/charts/HeightField3D";

/**
 * 실험 페이지(메뉴에 없음): 같은 센서 값을 두 방식의 3D 곡면으로 나란히 본다.
 * 왼쪽은 Barnes 보간(잰 값만 매끄럽게 잇는다), 오른쪽은 좌골 두 개를 가정한 모델이다.
 */
export default function IschialExperimentPage() {
  const { hello, lastSecond, source, url, connection } = useLiveSeconds();
  const grid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;
  const matrix = useMemo(
    () => toMatrix(grid, lastSecond?.norm),
    [grid, lastSecond],
  );
  const cells = useMemo(() => gridCells(grid), [grid]);
  const key = cellsKey(cells);
  const kernel = useMemo(
    () => makeBarnesKernel(grid.rows, grid.cols, cells),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 칸 목록은 key로 비교한다
    [grid.rows, grid.cols, key],
  );
  const barnes = useMemo(
    () => barnesGrid(kernel, matrix, "fade"),
    [kernel, matrix],
  );
  const fit = useMemo(
    () => fitIschial(matrix, kernel.n, undefined, kernel.cells),
    [matrix, kernel],
  );
  const points = useMemo<SamplePoint[]>(() => {
    const xs = sensorAxis(grid.cols);
    const ys = sensorAxis(grid.rows);
    return kernel.cells.map(([r, c]) => {
      const v = matrix[r]?.[c];
      return { x: xs[c], y: ys[r], v: Number.isFinite(v) ? (v as number) : 0 };
    });
  }, [matrix, grid.rows, grid.cols, kernel]);

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-4 p-4">
      <header>
        <h1 className="text-xl font-semibold">
          실험: 좌골 두 개를 가정한 3D 압력 곡면
        </h1>
        <p className="text-sm opacity-70">
          데이터: {source} ({url}) · 연결 {connection}. 서버 mock 패턴을 보려면
          설정에서 데이터 소스를 서버(ws)로 바꾸세요. 마우스로 돌려 볼 수 있고,
          카메라는 앉은 사람의 뒤쪽입니다(화면 왼쪽 = 사람의 왼쪽).
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h2 className="font-medium">Barnes 보간 (센서 값만 이어서 추정)</h2>
          <HeightField3D
            field={barnes}
            n={kernel.n}
            label="Barnes 보간 3D 압력 곡면"
            points={points}
          />
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="font-medium">좌골 두 개 모델 (가정이 들어간 추정)</h2>
          {fit ? (
            <HeightField3D
              field={fit.field}
              n={kernel.n}
              label="좌골 두 개 모델 3D 압력 곡면"
              points={points}
            />
          ) : (
            <p className="text-sm opacity-70">센서 값이 없습니다.</p>
          )}
        </section>
      </div>

      {fit && (
        <p className="text-sm">
          맞춘 값: 왼쪽 높이 {fit.left.toFixed(2)}, 오른쪽 높이{" "}
          {fit.right.toFixed(2)}, 앞뒤 위치 {fit.cy.toFixed(2)}, 폭{" "}
          {fit.sigma.toFixed(2)} · 센서 위치에서 오차(RMSE){" "}
          {fit.rmse.toFixed(3)}
        </p>
      )}
      <p className="text-sm opacity-70">
        오른쪽 곡면은 두 봉우리 사이 거리를 고정(
        {(BONE_HALF_GAP * 2).toFixed(2)}, 좌판 폭 40 cm와 좌골 간격 12.5 cm
        가정)하고 높이·위치·폭만 좌판 센서 값에 맞춘 것입니다. 잰 값이 아니라
        모양을 가정한 추정이며, 센서 사이의 골짜기는 실제로 확인되지 않았습니다.
        오차가 크면 이 가정이 데이터와 맞지 않는다는 뜻입니다.
      </p>
    </main>
  );
}
