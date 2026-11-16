"use client";

import { useMemo, type ReactNode } from "react";
import type { Balance, CenterOfPressure, SensorGrid } from "@/api/live/types";
import { HeatLegend, SeatHeatmap, toMatrix } from "@/components/charts";
import { HeightField3D, type SamplePoint } from "@/components/charts/HeightField3D";
import { PillToggle } from "@/components/ui/PillToggle";
import { barnesGrid, makeBarnesKernel, sensorAxis } from "@/lib/barnes";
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

/** 좌우(f1)·앞뒤(f2) 균형 */
export function BalancePanel({ balance }: { balance: Balance | null }) {
  const f1 = balance?.leftRight ?? 0;
  const f2 = balance?.frontBack ?? 0;
  return (
    <Panel title="균형 지표">
      <Row label="f1 좌우 차이" value={signed(f1)} />
      <Bar value={-f1} />
      <Ends left="좌측 쏠림" right="우측 쏠림" />
      <Row label="f2 전후 차이" value={signed(f2)} />
      <Bar value={f2} />
      <Ends left="뒤 쏠림" right="앞 쏠림" />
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
type SurfaceModel = "barnes" | "ischial";
const useMapView = createStoredChoice<MapView>("sitsense.pressureMapView", ["flat", "surface"], "flat");
const useSurfaceModel = createStoredChoice<SurfaceModel>("sitsense.pressureSurfaceModel", ["barnes", "ischial"], "barnes");

/**
 * 압력 분포 카드. 평면은 위에서 본 지도(Barnes 24×24)와 압력 중심,
 * 3D 그래프는 같은 값을 z축 높이로 세운 곡면과 센서 16개 점을 보인다.
 */
export function PressureMapPanel({
  grid,
  norm,
  cop,
  caption = "센서 16개 값으로 칸 사이를 채운 추정치",
}: {
  grid: SensorGrid;
  norm: readonly number[] | null;
  cop: CenterOfPressure | null;
  caption?: string;
}) {
  const [view, setView] = useMapView();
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
      {view === "flat" ? <SeatHeatmap grid={grid} norm={norm} mode="interp" cop={cop} /> : <PressureSurface grid={grid} norm={norm} />}
      <div className="flex items-center justify-between gap-2">
        <HeatLegend />
        <span className="text-[11px] text-muted">{caption}</span>
      </div>
    </Panel>
  );
}

/** 3D 그래프: Barnes 보간 곡면 또는 좌골 두 개 가우시안 모델(가정) */
function PressureSurface({ grid, norm }: { grid: SensorGrid; norm: readonly number[] | null }) {
  const [model, setModel] = useSurfaceModel();
  const matrix = useMemo(() => toMatrix(grid, norm), [grid, norm]);
  const kernel = useMemo(() => makeBarnesKernel(grid.rows, grid.cols), [grid.rows, grid.cols]);
  const barnes = useMemo(() => (model === "barnes" ? barnesGrid(kernel, matrix, "fade") : null), [model, kernel, matrix]);
  const fit = useMemo(() => (model === "ischial" ? fitIschial(matrix, kernel.n) : null), [model, matrix, kernel.n]);
  const points = useMemo<SamplePoint[]>(() => {
    const xs = sensorAxis(grid.cols);
    const ys = sensorAxis(grid.rows);
    return matrix.flatMap((row, r) => row.map((v, c) => ({ x: xs[c], y: ys[r], v: Number.isFinite(v) ? v : 0 })));
  }, [matrix, grid.rows, grid.cols]);
  const field = model === "barnes" ? barnes : (fit?.field ?? null);

  return (
    <div className="flex flex-col gap-2.5">
      {field ? (
        <HeightField3D field={field} n={kernel.n} points={points} tone="card" label="좌판 압력 3D 곡면. 흰 점은 센서 16개의 값" />
      ) : (
        <p className="py-10 text-center text-[12px] text-muted">센서 값이 없습니다.</p>
      )}
      <p className="text-center font-serif text-[11px] italic text-muted">
        <span className="text-[#f87171]">x</span> 좌 → 우 · <span className="text-[#4ade80]">y</span> 앞 → 뒤 ·{" "}
        <span className="text-[#60a5fa]">z</span> 압력(0~1) · 흰 점: 센서 값
      </p>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted">곡면 모델</span>
        <PillToggle
          ariaLabel="3D 곡면 모델"
          value={model}
          onChange={setModel}
          options={[
            { value: "barnes", label: "Barnes 보간" },
            { value: "ischial", label: "좌골 두 개(가정)" },
          ]}
        />
      </div>
    </div>
  );
}
