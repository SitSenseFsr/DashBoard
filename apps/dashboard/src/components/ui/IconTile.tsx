import type { LucideIcon } from "lucide-react";
import { toneColors, type Tone } from "@/lib/theme";
import { cn } from "./cn";

/** 40px 아이콘 타일(파스텔 배경 + 색 아이콘) */
export function IconTile({
  icon: Icon,
  tone = "primary",
  size = 40,
  className,
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: number;
  className?: string;
}) {
  const c = toneColors[tone];
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-[10px] transition-colors", className)}
      style={{ width: size, height: size, backgroundColor: c.bg, color: c.fg }}
      aria-hidden
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  );
}
