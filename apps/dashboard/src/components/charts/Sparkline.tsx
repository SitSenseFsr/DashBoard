"use client";

import { useMemo } from "react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";

/**
 * 축, 격자, 툴팁 없는 48px 추세선. null은 선을 끊는다(예: 미착석).
 * 값 자체는 같은 카드의 큰 숫자가 보여 주므로 툴팁을 두지 않는다.
 */
export function Sparkline({
  data,
  color,
  height = 48,
  domain,
}: {
  data: readonly (number | null)[];
  color: string;
  height?: number;
  domain?: [number, number];
}) {
  const rows = useMemo(
    () => data.map((v, i) => ({ i, v: v !== null && Number.isFinite(v) ? v : null })),
    [data],
  );
  return (
    <div style={{ height }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 4, right: 2, bottom: 4, left: 2 }}>
          <YAxis hide domain={domain ?? ["auto", "auto"]} />
          <Line
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={false}
            activeDot={false}
            isAnimationActive={false}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
