import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { toneColors, type Tone } from "@/lib/theme";
import { Sparkline } from "../charts/Sparkline";
import { Card } from "./Card";
import { IconTile } from "./IconTile";

export interface StatCardProps {
  icon: LucideIcon;
  tone?: Tone;
  /** 오른쪽 위 배지(Badge) */
  badge?: ReactNode;
  label: string;
  value: ReactNode;
  /** 값 옆 12px 대문자 단위 */
  unit?: string;
  /** 값 아래에 붙는 내용(막대, 보조 문구 등) */
  children?: ReactNode;
  /** 48px 스파크라인. 생략하면 그리지 않는다 */
  trend?: readonly (number | null)[];
  /** 스파크라인 색. 기본은 아이콘 색 */
  trendColor?: string;
  /** 스파크라인 y 범위. 생략하면 자동 */
  trendDomain?: [number, number];
}

/**
 * 아이콘 타일, 배지, 라벨, 큰 값, 스파크라인으로 된 지표 카드.
 * 여러 개를 grid로 한 줄에 둔다.
 */
export function StatCard({
  icon,
  tone = "primary",
  badge,
  label,
  value,
  unit,
  children,
  trend,
  trendColor,
  trendDomain,
}: StatCardProps) {
  return (
    <Card className="flex min-w-0 flex-col">
      <div className="flex items-start justify-between gap-2">
        <IconTile icon={icon} tone={tone} />
        {badge}
      </div>
      <p className="mt-4 text-[13px] font-medium text-body">{label}</p>
      <div className="mt-1 flex min-w-0 items-baseline gap-1.5">
        <span className="num truncate text-[30px] font-extrabold leading-9 tracking-[-0.01em] text-heading">
          {value}
        </span>
        {unit ? (
          <span className="text-[12px] font-semibold uppercase tracking-wide text-muted">{unit}</span>
        ) : null}
      </div>
      {children}
      {trend ? (
        <div className="mt-auto pt-3">
          <Sparkline data={trend} color={trendColor ?? toneColors[tone].fg} domain={trendDomain} />
        </div>
      ) : null}
    </Card>
  );
}
