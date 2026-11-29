"use client";

import { useEffect, useMemo, useRef } from "react";
import { mirrorBack, rotateSeat180 } from "@/api/live/seatWiring";
import type { CenterOfPressure, SensorGrid } from "@/api/live/types";
import { barnesGrid, type Cell, cellsKey, gridCells, makeBarnesKernel, sensorAxis } from "@/lib/barnes";
import { HEAT_GRADIENT_CSS, heatColor, heatTextColor } from "@/lib/heatColor";
import { cn } from "../ui/cn";

export type HeatmapMode = "grid" | "interp";

/** layout의 row/col 순서로 값을 늘어놓는다. channel이 null이거나 값이 없으면 0 */
export function toMatrix(grid: SensorGrid, values: readonly number[] | null | undefined): number[][] {
  const m = Array.from({ length: grid.rows }, () => Array<number>(grid.cols).fill(0));
  for (const s of grid.sensors) {
    const v = s.channel !== null ? values?.[s.channel] : undefined;
    if (s.row < grid.rows && s.col < grid.cols) m[s.row][s.col] = Number.isFinite(v) ? (v as number) : 0;
  }
  return m;
}

const CANVAS_PX = 512;

/** Barnes 보간 24×24 칸을 하나씩 칠한다. 센서가 있는 칸(cells)의 값만 보간에 쓴다 */
function InterpolatedCanvas({ matrix, cells, label }: { matrix: number[][]; cells: readonly Cell[]; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  const key = cellsKey(cells);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 칸 목록은 key로 비교한다
  const kernel = useMemo(() => (rows && cols && cells.length ? makeBarnesKernel(rows, cols, cells) : null), [rows, cols, key]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !kernel) return;
    const n = kernel.n;
    const field = barnesGrid(kernel, matrix, "fade");
    const size = canvas.width;

    // 24×24 칸을 하나씩 그린다. 칸 색은 그 칸 값의 연속 색이다
    const edge = (i: number) => Math.round((i / n) * size);
    for (let gy = 0; gy < n; gy++) {
      for (let gx = 0; gx < n; gx++) {
        ctx.fillStyle = heatColor(field[gy * n + gx]);
        ctx.fillRect(edge(gx), edge(gy), edge(gx + 1) - edge(gx), edge(gy + 1) - edge(gy));
      }
    }
    // 칸 경계선
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      const p = edge(i) + 0.5;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.stroke();
  }, [matrix, kernel]);

  return (
    <canvas
      ref={ref}
      width={CANVAS_PX}
      height={CANVAS_PX}
      role="img"
      aria-label={label}
      className="absolute inset-0 size-full rounded-[12px]"
    />
  );
}

/** 보간 지도 위에 센서가 있는 자리를 작은 고리로 찍는다(보간에 쓴 좌표와 같은 자리) */
function SensorMarks({ rows, cols, cells }: { rows: number; cols: number; cells: readonly Cell[] }) {
  const xs = sensorAxis(cols);
  const ys = sensorAxis(rows);
  return (
    <>
      {cells.map(([r, c]) => (
        <span
          key={`${r}.${c}`}
          aria-hidden
          className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-black/25"
          style={{ left: `${xs[c] * 100}%`, top: `${ys[r] * 100}%` }}
        />
      ))}
    </>
  );
}

export interface SeatHeatmapProps {
  /** hello.layout.seat */
  grid: SensorGrid;
  /** second.norm (0~1, 채널 순서) */
  norm: readonly number[] | null;
  /** second.median (ADC, 칸 안에 표시) */
  median?: readonly number[] | null;
  mode: HeatmapMode;
  /** grid·cop는 앉은 사람 기준(row 0 = 앞). true면 의자 정면에서 본 모습으로 돌려 그린다 */
  fromFront?: boolean;
  cop?: CenterOfPressure | null;
  className?: string;
}

/**
 * 좌판 히트맵. 위가 앞(무릎 쪽), 왼쪽이 앉은 사람의 왼쪽이다. fromFront면 의자 정면에서 본 모습으로
 * 그린다(180도 돌려 위가 뒤, 왼쪽이 앉은 사람의 오른쪽).
 * grid: 칸마다 센서 id와 값, interp: Barnes 2회 패스 24×24 보간(가장자리 감쇠) 칸.
 * CoP는 흰 테두리의 파란 점.
 */
export function SeatHeatmap({ grid: seatGrid, norm, median, mode, cop: seatCop, fromFront = false, className }: SeatHeatmapProps) {
  const grid = useMemo(() => (fromFront ? rotateSeat180(seatGrid) : seatGrid), [fromFront, seatGrid]);
  const cop = fromFront && seatCop ? { x: -seatCop.x, y: -seatCop.y } : seatCop;
  const labels = fromFront ? { top: "뒤", left: "우", right: "좌", bottom: "앞" } : { top: "앞", left: "좌", right: "우", bottom: "뒤" };
  const matrix = useMemo(() => toMatrix(grid, norm), [grid, norm]);
  const cells = useMemo(() => gridCells(grid), [grid]);
  const cellFracX = 1 / grid.cols;
  const cellFracY = 1 / grid.rows;
  const copLeft = cop ? (cellFracX / 2 + ((clamp1(cop.x) + 1) / 2) * (1 - cellFracX)) * 100 : null;
  const copTop = cop ? (cellFracY / 2 + ((clamp1(cop.y) + 1) / 2) * (1 - cellFracY)) * 100 : null;
  const sorted = [...grid.sensors].sort((a, b) => a.row - b.row || a.col - b.col);

  return (
    <div className={cn("grid grid-cols-[auto_1fr_auto] grid-rows-[auto_1fr_auto] items-center gap-2", className)}>
      <EdgeLabel className="col-start-2 justify-self-center">{labels.top}</EdgeLabel>
      <EdgeLabel className="col-start-1 row-start-2">{labels.left}</EdgeLabel>
      <div className="relative col-start-2 row-start-2 aspect-square w-full">
        {mode === "grid" ? (
          <div
            className="absolute inset-0 grid gap-1"
            style={{
              gridTemplateColumns: `repeat(${grid.cols}, 1fr)`,
              gridTemplateRows: `repeat(${grid.rows}, 1fr)`,
            }}
          >
            {sorted.map((s) => {
              const v = matrix[s.row]?.[s.col] ?? 0;
              const raw = s.channel !== null ? median?.[s.channel] : undefined;
              // 이름은 ESP32 채널 번호(C0~C15). 배선 안 된 자리만 센서 id로 부른다
              const name = s.channel !== null ? `C${s.channel}` : s.id;
              return (
                <div
                  key={s.id}
                  className="flex flex-col justify-between rounded-[8px] p-1.5 transition-colors duration-300"
                  style={{
                    backgroundColor: heatColor(v),
                    color: heatTextColor(v),
                    gridRow: s.row + 1,
                    gridColumn: s.col + 1,
                  }}
                  title={`${name} · ${Number.isFinite(raw) ? raw : "—"}`}
                >
                  <span className="text-[10px] font-semibold opacity-80">{name}</span>
                  <span className="num self-end text-[13px] font-bold leading-4">
                    {Number.isFinite(raw) ? raw : "—"}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <InterpolatedCanvas matrix={matrix} cells={cells} label={`좌판 압력, 위에서 본 모습. 고리는 센서 ${cells.length}개의 자리`} />
            <SensorMarks rows={grid.rows} cols={grid.cols} cells={cells} />
          </>
        )}
        {copLeft !== null && copTop !== null ? (
          <span
            className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-primary shadow-[0_1px_6px_rgba(15,23,42,0.35)] transition-[left,top] duration-500 ease-out"
            style={{ left: `${copLeft}%`, top: `${copTop}%` }}
            title={`압력 중심 x ${cop!.x.toFixed(2)}, y ${cop!.y.toFixed(2)}`}
          />
        ) : null}
      </div>
      <EdgeLabel className="col-start-3 row-start-2">{labels.right}</EdgeLabel>
      <EdgeLabel className="col-start-2 row-start-3 justify-self-center">{labels.bottom}</EdgeLabel>
    </div>
  );
}

/** 등판에 값이 들어오는 센서가 하나라도 있는가(채널이 정해진 센서) */
export function hasBackValues(grid: SensorGrid): boolean {
  return grid.sensors.some((s) => s.channel !== null);
}

/**
 * 등판 히트맵. 위가 어깨 쪽, 왼쪽이 앉은 사람의 왼쪽이다. fromFront면 좌판과 같이 의자 정면에서 본 모습으로
 * 좌우를 뒤집는다. 채널이 정해진 센서만 보간에 쓰고, 하나도 없으면 아무것도 그리지 않는다.
 */
export function BackHeatmap({ grid: backGrid, norm, fromFront = false, className }: {
  /** hello.layout.back */
  grid: SensorGrid;
  /** 0~1, 채널 순서(좌판과 같은 배열) */
  norm: readonly number[] | null;
  fromFront?: boolean;
  className?: string;
}) {
  const grid = useMemo(() => (fromFront ? mirrorBack(backGrid) : backGrid), [fromFront, backGrid]);
  const matrix = useMemo(() => toMatrix(grid, norm), [grid, norm]);
  const cells = useMemo(() => gridCells({ ...grid, sensors: grid.sensors.filter((s) => s.channel !== null) }), [grid]);
  if (!cells.length) return null;
  const sides = fromFront ? { left: "우", right: "좌" } : { left: "좌", right: "우" };
  return (
    <div className={cn("grid grid-cols-[auto_1fr_auto] grid-rows-[auto_1fr_auto] items-center gap-2", className)}>
      <EdgeLabel className="col-start-2 justify-self-center">어깨</EdgeLabel>
      <EdgeLabel className="col-start-1 row-start-2">{sides.left}</EdgeLabel>
      <div className="relative col-start-2 row-start-2 aspect-square w-full">
        <InterpolatedCanvas matrix={matrix} cells={cells} label={`등판 압력, 고리는 센서 ${cells.length}개의 자리`} />
        <SensorMarks rows={grid.rows} cols={grid.cols} cells={cells} />
      </div>
      <EdgeLabel className="col-start-3 row-start-2">{sides.right}</EdgeLabel>
      <EdgeLabel className="col-start-2 row-start-3 justify-self-center">허리</EdgeLabel>
    </div>
  );
}

/** "낮음 → 높음" 그라데이션 범례 */
export function HeatLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 text-[11px] font-medium text-muted", className)}>
      <span>낮음</span>
      <span className="h-1.5 w-24 rounded-full" style={{ background: HEAT_GRADIENT_CSS }} aria-hidden />
      <span>높음</span>
    </div>
  );
}

function EdgeLabel({ children, className }: { children: string; className?: string }) {
  return <span className={cn("text-[11px] font-semibold text-muted", className)}>{children}</span>;
}

function clamp1(v: number) {
  return Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0;
}
