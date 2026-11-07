"use client";

import { useMemo } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { toMatrix } from "@/components/charts";
import { ConnectionNotice } from "./ConnectionNotice";
import { LiveHeader } from "./LiveHeader";
import { SeatScene } from "./scene/SeatScene";
import { AlertPanel, BalancePanel, PosturePanel, PressureMapPanel } from "./SidePanels";
import { TimelineCard } from "./TimelineCard";

/** `/` 실시간 화면(요구사항 명세서 기능 10). 왼쪽 3D 착석 뷰, 오른쪽 지표, 아래 자세 기록 */
export function LivePage() {
  const { hello, lastSecond } = useLiveSeconds();
  const layout = hello?.layout ?? DEFAULT_SENSOR_LAYOUT;
  const norm = lastSecond?.norm ?? null;
  const matrix = useMemo(() => toMatrix(layout.seat, norm), [layout.seat, norm]);
  const seated = lastSecond?.seated ?? false;

  return (
    <div className="flex flex-col gap-5">
      <LiveHeader />
      <ConnectionNotice />
      <div className="flex flex-wrap items-stretch gap-5">
        <div className="min-w-0 flex-[999_1_640px]">
          <SeatScene
            matrix={matrix}
            cop={lastSecond?.cop ?? null}
            postureId={seated ? (lastSecond?.posture?.id ?? null) : null}
            seated={seated}
          />
        </div>
        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          <PosturePanel />
          <AlertPanel />
          <BalancePanel />
          <PressureMapPanel />
        </aside>
      </div>
      <TimelineCard />
    </div>
  );
}
