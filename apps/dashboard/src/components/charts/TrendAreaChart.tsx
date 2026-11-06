"use client";

import { useId } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from "recharts";
import { colors } from "@/lib/theme";

export interface TrendSeries {
  key: string;
  label: string;
  color: string;
  /** area: 2px 선 + 25%→0% 그라데이션 면, line: 얇은 선 */
  kind: "area" | "line";
}

export type TrendRow = { x: number } & Record<string, number | null>;

export interface TrendAreaChartProps {
  data: readonly TrendRow[];
  series: readonly TrendSeries[];
  height?: number;
  yDomain?: [number, number];
  yTicks?: number[];
  formatY?: (v: number) => string;
  formatX?: (x: number) => string;
  /** 툴팁 제목(x 값) */
  formatTooltipX?: (x: number) => string;
  formatTooltipValue?: (v: number, key: string) => string;
}

const tick = { fontSize: 11, fill: colors.muted, fontWeight: 500 } as const;

/**
 * 시계열 면 차트. y축은 하나만 쓴다(단위가 다른 값은 같은 단위로 바꿔 넣는다).
 * 첫 area 시리즈가 주 시리즈이고 나머지는 얇은 선으로 그린다.
 */
export function TrendAreaChart({
  data,
  series,
  height = 260,
  yDomain,
  yTicks,
  formatY = (v) => String(v),
  formatX = (x) => String(x),
  formatTooltipX = formatX,
  formatTooltipValue = (v) => formatY(v),
}: TrendAreaChartProps) {
  const gid = useId().replace(/:/g, "");

  const renderTooltip = ({ active, payload, label }: TooltipContentProps<TooltipValueType, string | number>) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="rounded-[10px] border border-card-border bg-surface px-3 py-2 text-[12px] shadow-[var(--shadow-card)]">
        <p className="num mb-1 font-semibold text-heading">{formatTooltipX(Number(label))}</p>
        {series.map((s) => {
          const item = payload.find((p) => p.dataKey === s.key);
          const v = item?.value;
          return (
            <p key={s.key} className="num flex items-center gap-2 text-body">
              <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
              <span>{s.label}</span>
              <span className="ml-auto pl-3 font-semibold text-heading">
                {typeof v === "number" && Number.isFinite(v) ? formatTooltipValue(v, s.key) : "—"}
              </span>
            </p>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data as TrendRow[]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series
              .filter((s) => s.kind === "area")
              .map((s) => (
                <linearGradient key={s.key} id={`${gid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
          </defs>
          <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="4 4" />
          <XAxis
            dataKey="x"
            type="number"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(x: number) => formatX(x).toUpperCase()}
            tick={tick}
            tickLine={false}
            axisLine={false}
            tickMargin={10}
            minTickGap={36}
          />
          <YAxis
            domain={yDomain ?? ["auto", "auto"]}
            ticks={yTicks}
            tickFormatter={formatY}
            tick={tick}
            tickLine={false}
            axisLine={false}
            width={48}
            allowDataOverflow
          />
          <Tooltip
            content={renderTooltip}
            cursor={{ stroke: colors.muted, strokeWidth: 1 }}
            isAnimationActive={false}
          />
          {series.map((s) =>
            s.kind === "area" ? (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                fill={`url(#${gid}-${s.key})`}
                dot={false}
                activeDot={{ r: 4, stroke: colors.surface, strokeWidth: 2 }}
                isAnimationActive={false}
                connectNulls={false}
              />
            ) : (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={1.5}
                dot={false}
                activeDot={{ r: 4, stroke: colors.surface, strokeWidth: 2 }}
                isAnimationActive={false}
                connectNulls={false}
              />
            ),
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
