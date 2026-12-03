"use client";

import { flipRows } from "@/api/live/seatWiring";
import { ChevronDown } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { Balance, CenterOfPressure, SensorGrid } from "@/api/live/types";
import { BackHeatmap, hasBackValues, HeatLegend, SeatHeatmap, toMatrix } from "@/components/charts";
import { HeightField3D, type SamplePoint } from "@/components/charts/HeightField3D";
import { PillToggle } from "@/components/ui/PillToggle";
import { cellsKey, gridCells, makeBarnesKernel, sensorAxis } from "@/lib/barnes";
import { DENT_GRID, gaussDentGrid } from "@/lib/gaussDent";
import { fitIschial } from "@/lib/ischialFit";
import { createStoredChoice } from "@/lib/storedChoice";

function Panel({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface px-5 py-[18px] ${className ?? ""}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">{title}</h2>
        {aside ? <span className="font-mono text-[12px] text-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

const signed = (x: number) => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + Math.abs(x).toFixed(2);

function Bar({ value }: { value: number }) {
  // value는 -1~1. 오른쪽이 양수. ±0.5에서 막대가 끝까지 찬다
  const v = Number.isFinite(value) ? value : 0;
  const pct = Math.min(50, (Math.abs(v) / 0.5) * 50);
  return (
    <div className="relative h-2 rounded-full bg-track" aria-hidden>
      <span className="absolute -top-[3px] left-1/2 -ml-px h-3.5 w-0.5 bg-[#5a6068]" />
      <span
        className="absolute top-0 h-2 rounded-full bg-heading transition-[left,width] duration-500"
        style={{ left: `${v >= 0 ? 50 : 50 - pct}%`, width: `${pct}%` }}
      />
    </div>
  );
}

/** 좌우 쏠림을 한 문장으로. 앞뒤는 앉는 습관마다 원래 뒤쪽이 무거워 문장으로 말하지 않고 점으로만 보인다 */
function sideSentence(f1: number): string {
  const a = Math.abs(f1);
  if (a < 0.1) return "좌우 고르게 앉아 있어요";
  const side = f1 > 0 ? "왼쪽" : "오른쪽";
  return a < 0.25 ? `조금 ${side}으로 쏠렸어요` : `${side}으로 많이 쏠렸어요`;
}

/**
 * 무게가 실린 곳(f1 좌우, f2 앞뒤). 위에서 본 좌판 위의 점 하나와 한 문장으로 보이고,
 * 숫자와 막대는 "자세히" 안에 둔다(#55).
 */
export function BalancePanel({ balance }: { balance: Balance | null }) {
  const f1 = balance?.leftRight ?? 0;
  const f2 = balance?.frontBack ?? 0;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v / 0.5));
  // 화면 왼쪽 = 앉은 사람의 왼쪽, 위 = 앞
  const x = 50 - clamp(f1) * 38;
  const y = 50 - clamp(f2) * 38;
  return (
    <Panel title="무게가 실린 곳">
      <div className="flex items-center gap-4">
        <div className="relative size-[76px] flex-none rounded-[16px] bg-surface-2" aria-hidden>
          <span className="absolute inset-x-3 top-1/2 h-px bg-card-border" />
          <span className="absolute inset-y-3 left-1/2 w-px bg-card-border" />
          <span className="absolute left-1/2 top-1 -translate-x-1/2 text-[9px] text-muted">앞</span>
          <span
            className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-heading shadow-[0_0_0_5px_rgba(255,255,255,0.12)] motion-safe:transition-[left,top] motion-safe:duration-500"
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        </div>
        <p className="text-[16px] font-semibold leading-6 text-heading">{sideSentence(f1)}</p>
      </div>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] text-muted hover:text-body [&::-webkit-details-marker]:hidden">
          자세히
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex flex-col gap-3.5">
          <Row label="f1 좌우 차이" value={signed(f1)} />
          <Bar value={-f1} />
          <Ends left="좌측 쏠림" right="우측 쏠림" />
          <Row label="f2 전후 차이" value={signed(f2)} />
          <Bar value={f2} />
          <Ends left="뒤 쏠림" right="앞 쏠림" />
        </div>
      </details>
    </Panel>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[12px] text-muted">{label}</span>
      <b className="font-mono text-[15px] font-semibold text-heading">{value}</b>
    </div>
  );
}

function Ends({ left, right }: { left: string; right: string }) {
  return (
    <div className="-mt-2 flex justify-between text-[11px] text-muted">
      <span>{left}</span>
      <span>{right}</span>
    </div>
  );
}

type MapView = "flat" | "surface";
type SurfaceModel = "dent" | "ischial";
const useMapView = createStoredChoice<MapView>("sitsense.pressureMapView", ["flat", "surface"], "flat");
const useSurfaceModel = createStoredChoice<SurfaceModel>("sitsense.pressureSurfaceModel", ["dent", "ischial"], "dent");

/**
 * 압력 분포 카드. 평면은 위에서 본 좌판 지도(Barnes 24×24)와 압력 중심, 센서 자리의 고리를 보이고,
 * 등판에 값이 들어오는 센서가 있으면 그 위에 등판 지도를 작게 보인다(센서 값 카드와 같은 순서).
 * 3D 그래프는 센서마다 그 값 깊이로 가우시안 자국을 찍은 음각 곡면과 센서 위치의 점을 보인다.
 */
export function PressureMapPanel({
  grid,
  back,
  norm,
  cop,
  fromFront = false,
}: {
  grid: SensorGrid;
  /** hello.layout.back. 채널이 정해진 센서가 없으면 좌판만 그린다 */
  back?: SensorGrid;
  norm: readonly number[] | null;
  cop: CenterOfPressure | null;
  /** 실제 ESP32 방석: 위가 뒤인 앉은 사람 시점으로 그린다 */
  fromFront?: boolean;
}) {
  const [view, setView] = useMapView();
  // 등판은 값이 실제로 들어올 때만 그린다(채널 미정이거나, 기록 재생처럼 좌판 값만 있을 때는 좌판만)
  const showBack = Boolean(
    back && hasBackValues(back) && back.sensors.some((s) => s.channel !== null && Number.isFinite(norm?.[s.channel])),
  );
  return (
    <Panel title="압력 분포" aside={view === "flat" ? "위에서 본 모습" : "z = 압력"}>
      <PillToggle
        ariaLabel="압력 분포 보기 방식"
        value={view}
        onChange={setView}
        options={[
          { value: "flat", label: "평면" },
          { value: "surface", label: "3D 그래프" },
        ]}
      />
      {view === "flat" ? (
        <>
          {showBack ? (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-muted">등판</span>
              {/* 좌판 칸과 같은 크기가 되게 폭을 좁혀 가운데에 둔다 */}
              <div className="mx-auto" style={{ width: `${Math.min(1, Math.max(0.4, back!.cols / grid.cols)) * 100}%` }}>
                <BackHeatmap grid={back!} norm={norm} />
              </div>
              <span className="text-[11px] text-muted">좌판</span>
            </div>
          ) : null}
          <SeatHeatmap grid={grid} norm={norm} mode="interp" cop={cop} fromFront={fromFront} />
        </>
      ) : (
        <PressureSurface grid={fromFront ? flipRows(grid) : grid} norm={norm} />
      )}
      <HeatLegend />
    </Panel>
  );
}

/** 3D 그래프: 센서별 가우시안 자국 곡면 또는 좌골 두 개 가우시안 모델(가정) */
function PressureSurface({ grid, norm }: { grid: SensorGrid; norm: readonly number[] | null }) {
  const [model, setModel] = useSurfaceModel();
  const matrix = useMemo(() => toMatrix(grid, norm), [grid, norm]);
  const cells = useMemo(() => gridCells(grid), [grid]);
  const key = cellsKey(cells);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 칸 목록은 key로 비교한다
  const kernel = useMemo(() => makeBarnesKernel(grid.rows, grid.cols, cells), [grid.rows, grid.cols, key]);
  const dent = useMemo(
    () => (model === "dent" ? gaussDentGrid(matrix, grid.rows, grid.cols, kernel.cells) : null),
    [model, matrix, grid.rows, grid.cols, kernel],
  );
  const fit = useMemo(
    () => (model === "ischial" ? fitIschial(matrix, kernel.n, undefined, kernel.cells) : null),
    [model, matrix, kernel],
  );
  const points = useMemo<SamplePoint[]>(() => {
    const xs = sensorAxis(grid.cols);
    const ys = sensorAxis(grid.rows);
    return kernel.cells.map(([r, c]) => {
      const v = matrix[r]?.[c];
      return { x: xs[c], y: ys[r], v: Number.isFinite(v) ? (v as number) : 0 };
    });
  }, [matrix, grid.rows, grid.cols, kernel]);
  const field = model === "dent" ? dent : (fit?.field ?? null);
  const n = model === "dent" ? DENT_GRID : kernel.n;

  return (
    <div className="flex flex-col gap-2.5">
      {field ? (
        <HeightField3D field={field} n={n} points={points} tone="card" label={`좌판 압력 3D 곡면. 흰 점은 센서 ${kernel.cells.length}개의 값`} />
      ) : (
        <p className="py-10 text-center text-[12px] text-muted">센서 값이 없습니다.</p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted">곡면 모델</span>
        <PillToggle
          ariaLabel="3D 곡면 모델"
          value={model}
          onChange={setModel}
          options={[
            { value: "dent", label: "센서별 가우시안" },
            { value: "ischial", label: "좌골 두 개(가정)" },
          ]}
        />
      </div>
    </div>
  );
}
