"use client";

import { useMemo, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { ChartLegend, TrendAreaChart, type TrendRow, type TrendSeries } from "@/components/charts";
import { Card, CardHeader, PillToggle } from "@/components/ui";
import { finite, formatTimeOfDay } from "@/lib/posture";
import { colors } from "@/lib/theme";
import { lastN } from "./derived";

type Range = "1m" | "10m";
const RANGES = [
  { value: "1m", label: "1분" },
  { value: "10m", label: "10분" },
] as const;

const SERIES: TrendSeries[] = [
  { key: "lr", label: "좌우 균형", color: colors.primary, kind: "area" },
  { key: "fb", label: "전후 균형", color: colors.muted, kind: "line" },
  { key: "total", label: "총 압력", color: "#A78BFA", kind: "line" },
];

/** 좌우·전후 균형(-100~100%)과 총 압력(최대 대비 %)을 한 축에 그린다 */
export function TrendCard() {
  const { seconds, hello } = useLiveSeconds();
  const [range, setRange] = useState<Range>("1m");
  const channels = hello?.channelCount ?? 16;

  const data = useMemo<TrendRow[]>(
    () =>
      lastN(seconds, range === "1m" ? 60 : 600).map((s) => ({
        x: s.t,
        lr: s.seated ? Math.round(finite(s.balance.leftRight) * 1000) / 10 : null,
        fb: s.seated ? Math.round(finite(s.balance.frontBack) * 1000) / 10 : null,
        total: Math.round((finite(s.total) / Math.max(1, channels)) * 1000) / 10,
      })),
    [seconds, range, channels],
  );

  return (
    <Card className="h-full">
      <CardHeader
        title="주요 지표 추이"
        subtitle="균형은 양수일수록 왼쪽·앞쪽이 무겁고, 총 압력은 최대값 대비 비율입니다"
        action={<PillToggle ariaLabel="기간" options={RANGES} value={range} onChange={setRange} />}
      />
      <div className="mb-3">
        <ChartLegend
          items={SERIES.map((s) => ({ key: s.key, label: s.label, color: s.color, shape: s.kind === "area" ? "dot" : "line" }))}
        />
      </div>
      {data.length > 1 ? (
        <TrendAreaChart
          data={data}
          series={SERIES}
          height={260}
          yDomain={[-100, 100]}
          yTicks={[-100, -50, 0, 50, 100]}
          formatY={(v) => `${v}%`}
          formatX={(x) => formatTimeOfDay(x, range === "1m")}
          formatTooltipX={(x) => formatTimeOfDay(x)}
          formatTooltipValue={(v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`}
        />
      ) : (
        <div className="flex h-[260px] items-center justify-center text-[13px] text-muted">데이터를 모으는 중입니다</div>
      )}
    </Card>
  );
}
