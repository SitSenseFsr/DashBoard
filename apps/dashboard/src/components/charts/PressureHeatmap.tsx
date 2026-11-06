"use client";

import { useEffect, useMemo, useRef } from "react";
import type { CenterOfPressure, SensorGrid } from "@/api/live/types";
import { HEAT_GRADIENT_CSS, heatColor, heatRgb, heatTextColor } from "@/lib/heatColor";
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

const INTERP_RES = 32;

/** rows×cols 격자를 칸 중심 기준 쌍선형 보간으로 res×res로 늘린다 */
export function bilinear(matrix: number[][], res = INTERP_RES): Float32Array {
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  const out = new Float32Array(res * res);
  if (!rows || !cols) return out;
  for (let py = 0; py < res; py++) {
    const gy = Math.min(rows - 1, Math.max(0, ((py + 0.5) / res) * rows - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const ty = gy - y0;
    for (let px = 0; px < res; px++) {
      const gx = Math.min(cols - 1, Math.max(0, ((px + 0.5) / res) * cols - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(cols - 1, x0 + 1);
      const tx = gx - x0;
      const top = matrix[y0][x0] * (1 - tx) + matrix[y0][x1] * tx;
      const bottom = matrix[y1][x0] * (1 - tx) + matrix[y1][x1] * tx;
      out[py * res + px] = top * (1 - ty) + bottom * ty;
    }
  }
  return out;
}

function InterpolatedCanvas({ matrix, label }: { matrix: number[][]; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const values = bilinear(matrix);
    const small = document.createElement("canvas");
    small.width = INTERP_RES;
    small.height = INTERP_RES;
    const sctx = small.getContext("2d");
    if (!sctx) return;
    const img = sctx.createImageData(INTERP_RES, INTERP_RES);
    for (let i = 0; i < values.length; i++) {
      const [r, g, b] = heatRgb(values[i]);
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
  }, [matrix]);

  return (
    <canvas
      ref={ref}
      width={512}
      height={512}
      role="img"
      aria-label={label}
      className="absolute inset-0 size-full rounded-[12px]"
    />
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
  cop?: CenterOfPressure | null;
  className?: string;
}

/**
 * 좌판 히트맵. 위가 앞(무릎 쪽), 왼쪽이 앉은 사람의 왼쪽이다.
 * grid: 칸마다 센서 id와 값, interp: 32×32 쌍선형 보간. CoP는 흰 테두리의 파란 점.
 */
export function SeatHeatmap({ grid, norm, median, mode, cop, className }: SeatHeatmapProps) {
  const matrix = useMemo(() => toMatrix(grid, norm), [grid, norm]);
  const cellFracX = 1 / grid.cols;
  const cellFracY = 1 / grid.rows;
  const copLeft = cop ? (cellFracX / 2 + ((clamp1(cop.x) + 1) / 2) * (1 - cellFracX)) * 100 : null;
  const copTop = cop ? (cellFracY / 2 + ((clamp1(cop.y) + 1) / 2) * (1 - cellFracY)) * 100 : null;
  const sorted = [...grid.sensors].sort((a, b) => a.row - b.row || a.col - b.col);

  return (
    <div className={cn("grid grid-cols-[auto_1fr_auto] grid-rows-[auto_1fr_auto] items-center gap-2", className)}>
      <EdgeLabel className="col-start-2 justify-self-center">앞</EdgeLabel>
      <EdgeLabel className="col-start-1 row-start-2">좌</EdgeLabel>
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
                  title={`${s.id} · ${Number.isFinite(raw) ? raw : "—"}`}
                >
                  <span className="text-[10px] font-semibold opacity-80">{s.id}</span>
                  <span className="num self-end text-[13px] font-bold leading-4">
                    {Number.isFinite(raw) ? raw : "—"}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <InterpolatedCanvas matrix={matrix} label="좌판 압력 보간 히트맵" />
            {/* 센서 위치 표시 */}
            {sorted.map((s) => (
              <span
                key={s.id}
                className="absolute size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70"
                style={{
                  left: `${(s.col + 0.5) * cellFracX * 100}%`,
                  top: `${(s.row + 0.5) * cellFracY * 100}%`,
                }}
                aria-hidden
              />
            ))}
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
      <EdgeLabel className="col-start-3 row-start-2">우</EdgeLabel>
      <EdgeLabel className="col-start-2 row-start-3 justify-self-center">뒤</EdgeLabel>
    </div>
  );
}

export interface BackrestHeatmapProps {
  /** hello.layout.back */
  grid: SensorGrid;
  /** second.back?.norm. null이면 미연결로 그린다 */
  norm: readonly number[] | null;
  median?: readonly number[] | null;
  className?: string;
}

/** 등받이 2×3(세로). 위가 위쪽이다. 연결 전에는 흐리게 그린다 */
export function BackrestHeatmap({ grid, norm, median, className }: BackrestHeatmapProps) {
  const connected = norm !== null;
  // back.median/norm은 layout.back.sensors 순서(B01…B06)를 따른다.
  const cells = grid.sensors.map((s, index) => ({ ...s, index }));
  return (
    <div
      className={cn("grid gap-1", className)}
      style={{
        gridTemplateColumns: `repeat(${grid.cols}, 1fr)`,
        gridTemplateRows: `repeat(${grid.rows}, 1fr)`,
        aspectRatio: `${grid.cols} / ${grid.rows * 1.05}`,
      }}
    >
      {cells.map((s) => {
        const v = connected ? (norm[s.index] ?? 0) : 0;
        const raw = connected ? median?.[s.index] : undefined;
        return (
          <div
            key={s.id}
            className={cn(
              "flex flex-col justify-between rounded-[8px] p-1.5 transition-colors duration-300",
              !connected && "border border-dashed border-card-border bg-[#F8FAFC] text-muted",
            )}
            style={{
              gridRow: s.row + 1,
              gridColumn: s.col + 1,
              ...(connected ? { backgroundColor: heatColor(v), color: heatTextColor(v) } : {}),
            }}
          >
            <span className="text-[10px] font-semibold opacity-80">{s.id}</span>
            <span className="num self-end text-[12px] font-bold">{Number.isFinite(raw) ? raw : "—"}</span>
          </div>
        );
      })}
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
