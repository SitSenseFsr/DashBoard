import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

/** 흰 배경, 16px 모서리, 옅은 그림자의 기본 카드 */
export function Card({ className, children, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn(
        "rounded-[var(--radius-card)] border border-card-border bg-surface p-5 shadow-[var(--shadow-card)] lg:p-6",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** 오른쪽 위(토글, 배지 등) */
  action?: ReactNode;
  className?: string;
}

/** 카드 제목 16px/700과 12px 보조 문구 */
export function CardHeader({ title, subtitle, action, className }: CardHeaderProps) {
  return (
    <div className={cn("mb-4 flex items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-[16px] font-bold leading-6 text-heading">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[12px] leading-4 text-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
