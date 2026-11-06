"use client";

import { cn } from "./cn";

export interface PillOption<T extends string> {
  value: T;
  label: string;
}

/** 카드 오른쪽 위의 알약 토글. 선택된 것은 primary 배경 + 흰 글자 */
export function PillToggle<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  options: readonly PillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("inline-flex gap-1.5", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-8 rounded-full px-3.5 text-[12px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              active
                ? "bg-primary text-white"
                : "border border-card-border bg-surface text-body hover:bg-primary-soft",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
