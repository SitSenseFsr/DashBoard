import type { ReactNode } from "react";
import { toneColors, type Tone } from "@/lib/theme";
import { cn } from "./cn";

export interface BadgeProps {
  tone?: Tone;
  /** 앞에 붙는 색 점. 자세 칩처럼 색이 정체를 나타낼 때 쓴다 */
  dotColor?: string;
  children: ReactNode;
  className?: string;
}

/** 작은 알약 배지(예: "▲ 2.4%", "안정", "P1") */
export function Badge({ tone = "neutral", dotColor, children, className }: BadgeProps) {
  const c = toneColors[tone];
  return (
    <span
      className={cn(
        "num inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold",
        className,
      )}
      style={{ backgroundColor: c.bg, color: c.fg }}
    >
      {dotColor ? (
        <span className="size-2 rounded-full" style={{ backgroundColor: dotColor }} aria-hidden />
      ) : null}
      {children}
    </span>
  );
}
