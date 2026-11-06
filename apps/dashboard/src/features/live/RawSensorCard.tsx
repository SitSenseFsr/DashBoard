"use client";

import { DEFAULT_SENSOR_LAYOUT, useLiveFrames, useLiveSeconds } from "@/api/live";
import { Card, CardHeader } from "@/components/ui";
import { finite } from "@/lib/posture";

const ADC_MAX = 4095;

/** C0~C15 원시 ADC 값. 5Hz로 다시 그린다 */
export function RawSensorCard() {
  const { hello, status } = useLiveSeconds();
  const { lastFrame } = useLiveFrames(200);
  const grid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;
  const cells = [...grid.sensors].sort((a, b) => a.row - b.row || a.col - b.col);
  const fps = status && status.lastFrameAgoMs !== null ? finite(status.frameHz).toFixed(1) : "—";

  return (
    <Card className="h-full">
      <CardHeader
        title="센서 원시값"
        subtitle={<span className="num">seq {lastFrame?.seq ?? "—"} · {fps} fps</span>}
      />
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }}
      >
        {cells.map((s) => {
          const raw = s.channel !== null ? lastFrame?.raw[s.channel] : undefined;
          const has = typeof raw === "number" && Number.isFinite(raw);
          const ratio = has ? Math.min(1, Math.max(0, raw / ADC_MAX)) : 0;
          return (
            <div key={s.id} className="rounded-[10px] border border-grid bg-[#FAFBFD] px-2 py-2">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[11px] font-bold text-heading">{s.channel !== null ? `C${s.channel}` : "—"}</span>
                <span className="text-[10px] font-medium text-muted">{s.id}</span>
              </div>
              <p className="num mt-1 text-[14px] font-bold leading-5 text-heading">{has ? raw : "—"}</p>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-grid" aria-hidden>
                <div className="h-full rounded-full bg-primary" style={{ width: `${ratio * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
