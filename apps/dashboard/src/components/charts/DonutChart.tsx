"use client";

import { Cell, Pie, PieChart } from "recharts";
import { colors } from "@/lib/theme";

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface DonutChartProps {
  segments: readonly DonutSegment[];
  /** 가운데 큰 숫자 */
  centerValue: string;
  /** 가운데 숫자 옆 작은 단위 */
  centerUnit?: string;
  /** 가운데 숫자 아래 작은 대문자 라벨 */
  centerLabel: string;
  /** 범례 오른쪽 값. 기본은 value 그대로 */
  formatValue?: (value: number) => string;
  size?: number;
}

/**
 * 부분-전체 도넛(160px, 안쪽 62 / 바깥 76). 가운데 합계, 아래 범례 행.
 * 범례가 이름, 값, 비율을 모두 보여 주므로 색만으로 구분하지 않는다.
 */
export function DonutChart({
  segments,
  centerValue,
  centerUnit,
  centerLabel,
  formatValue = (v) => String(v),
  size = 160,
}: DonutChartProps) {
  const total = segments.reduce((a, s) => a + (Number.isFinite(s.value) ? s.value : 0), 0);
  const visible = segments.filter((s) => s.value > 0);
  const scale = size / 160;

  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <PieChart width={size} height={size}>
          <Pie
            data={[{ v: 1 }]}
            dataKey="v"
            innerRadius={62 * scale}
            outerRadius={76 * scale}
            fill={colors.grid}
            stroke="none"
            isAnimationActive={false}
          />
          {visible.length > 0 ? (
            <Pie
              data={visible as DonutSegment[]}
              dataKey="value"
              nameKey="label"
              innerRadius={62 * scale}
              outerRadius={76 * scale}
              startAngle={90}
              endAngle={-270}
              cornerRadius={7 * scale}
              paddingAngle={visible.length > 1 ? 2 : 0}
              stroke="none"
              isAnimationActive={false}
            >
              {visible.map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
          ) : null}
        </PieChart>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="flex items-baseline gap-0.5">
            <span className="num text-[28px] font-extrabold leading-8 text-heading">{centerValue}</span>
            {centerUnit ? <span className="text-[12px] font-semibold text-muted">{centerUnit}</span> : null}
          </span>
          <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
            {centerLabel}
          </span>
        </div>
      </div>
      <ul className="mt-5 w-full space-y-2.5">
        {segments.map((s) => {
          const pct = total > 0 ? (s.value / total) * 100 : 0;
          return (
            <li key={s.key} className="flex items-center gap-2.5 text-[13px]">
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
              <span className="font-medium text-body">{s.label}</span>
              <span className="num ml-auto text-heading">
                <span className="font-semibold">{formatValue(s.value)}</span>
                <span className="ml-1 text-muted">({pct.toFixed(pct > 0 && pct < 1 ? 1 : 0)}%)</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
