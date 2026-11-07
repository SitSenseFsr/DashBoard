"use client";

import { useState } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { HeatLegend, SeatHeatmap, type HeatmapMode } from "@/components/charts";
import { Card, CardHeader, PillToggle } from "@/components/ui";
import { finite } from "@/lib/posture";

const MODES = [
  { value: "grid", label: "격자" },
  { value: "interp", label: "보간" },
  { value: "3d", label: "입체" },
] as const;

const signed = (v: number) => {
  const r = Math.round(v * 100) / 100 || 0; // -0 → 0
  return `${r > 0 ? "+" : ""}${r.toFixed(2)}`;
};

/** 좌판 4×4와 압력 중심. 값은 second 메시지(1초 중앙값)를 쓴다. 등받이는 펌웨어 연결 전이라 그리지 않는다 */
export function PressureCard() {
  const { hello, lastSecond } = useLiveSeconds();
  const [mode, setMode] = useState<HeatmapMode>("3d");
  const layout = hello?.layout ?? DEFAULT_SENSOR_LAYOUT;
  const cop = lastSecond?.cop ?? null;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="압력 분포"
        subtitle="좌판 4×4 · 압력 중심(CoP)"
        action={<PillToggle ariaLabel="히트맵 표시 방식" options={MODES} value={mode} onChange={setMode} />}
      />
      <div className="flex flex-1 flex-wrap items-start justify-center gap-x-10 gap-y-6 py-2">
        <div className="w-full max-w-[360px]">
          <p className="mb-2 text-[13px] font-medium text-body">좌판</p>
          <SeatHeatmap
            grid={layout.seat}
            norm={lastSecond?.norm ?? null}
            median={lastSecond?.median ?? null}
            mode={mode}
            cop={cop}
          />
          {mode === "interp" ? (
            <p className="mt-2 text-[11px] leading-4 text-muted">
              Barnes 2회 패스 보간, 24×24칸. 값은 시각화용 추정치입니다.
            </p>
          ) : mode === "3d" ? (
            <p className="mt-2 text-[11px] leading-4 text-muted">
              압력이 높을수록 깊게 꺼집니다. 드래그해서 돌리고, 두 번 누르면 처음 각도로 돌아옵니다. 값은 시각화용 추정치입니다.
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-grid pt-4">
        <HeatLegend />
        <dl className="num flex items-center gap-4 text-[12px]">
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-white bg-primary shadow-[0_0_0_1px_#CBD5E1]" aria-hidden />
            <dt className="text-muted">CoP</dt>
            <dd className="font-semibold text-heading">
              {cop ? `x ${signed(finite(cop.x))} · y ${signed(finite(cop.y))}` : "—"}
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-muted">총 압력</dt>
            <dd className="font-semibold text-heading">{lastSecond ? finite(lastSecond.total).toFixed(2) : "—"}</dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}
