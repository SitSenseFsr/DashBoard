"use client";

import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { HeatLegend, SeatHeatmap, type HeatmapMode } from "@/components/charts";
import { Card, CardHeader } from "@/components/ui";
import { finite } from "@/lib/posture";

/** 같은 좌판 압력을 두 방향에서 나란히 보여 준다 */
const VIEWS: ReadonlyArray<{ mode: HeatmapMode; title: string; showCop: boolean }> = [
  { mode: "interp", title: "위에서 본 모습", showCop: true },
  { mode: "3d", title: "기울여 본 모습", showCop: false },
];

const signed = (v: number) => {
  const r = Math.round(v * 100) / 100 || 0; // -0 → 0
  return `${r > 0 ? "+" : ""}${r.toFixed(2)}`;
};

/** 좌판 압력과 압력 중심. 값은 second 메시지(1초 중앙값)를 쓴다. 등받이는 펌웨어 연결 전이라 그리지 않는다 */
export function PressureCard() {
  const { hello, lastSecond } = useLiveSeconds();
  const layout = hello?.layout ?? DEFAULT_SENSOR_LAYOUT;
  const cop = lastSecond?.cop ?? null;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader title="압력 분포" subtitle="좌판 센서 16개 · 압력 중심(CoP)" />
      <div className="grid flex-1 grid-cols-1 items-start justify-items-center gap-x-8 gap-y-6 py-2 md:grid-cols-2">
        {VIEWS.map((v) => (
          <div key={v.mode} className="w-full max-w-[360px]">
            <p className="mb-2 text-[13px] font-medium text-body">{v.title}</p>
            <SeatHeatmap
              grid={layout.seat}
              norm={lastSecond?.norm ?? null}
              median={lastSecond?.median ?? null}
              mode={v.mode}
              cop={v.showCop ? cop : null}
            />
          </div>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] leading-4 text-muted">
        센서 16개 값으로 칸 사이를 채운 추정치입니다. 압력이 높을수록 진하고 깊게 보입니다. 오른쪽 그림은 드래그해서 돌릴 수 있고,
        두 번 누르면 처음 각도로 돌아옵니다.
      </p>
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
