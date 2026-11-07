"use client";

import { useState } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { BackrestHeatmap, HeatLegend, SeatHeatmap, type HeatmapMode } from "@/components/charts";
import { Badge, Card, CardHeader, PillToggle } from "@/components/ui";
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

/** 좌판 4×4, 등받이 2×3, 압력 중심. 값은 second 메시지(1초 중앙값)를 쓴다 */
export function PressureCard() {
  const { hello, lastSecond } = useLiveSeconds();
  const [mode, setMode] = useState<HeatmapMode>("3d");
  const layout = hello?.layout ?? DEFAULT_SENSOR_LAYOUT;
  const back = lastSecond?.back ?? null;
  const cop = lastSecond?.cop ?? null;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="압력 분포"
        subtitle="좌판 4×4 · 등받이 2×3 · 압력 중심(CoP)"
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
        <div className="w-[150px]">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[13px] font-medium text-body">등받이</p>
            {back === null ? <Badge className="h-5 px-2 text-[11px]">미연결</Badge> : null}
          </div>
          <BackrestHeatmap
            grid={layout.back}
            norm={back?.norm ?? null}
            median={back?.median ?? null}
            className={back === null ? "opacity-80" : undefined}
          />
          {back === null ? (
            <p className="mt-2 text-[11px] leading-4 text-muted">등받이 센서는 아직 펌웨어에 연결되지 않았습니다.</p>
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
