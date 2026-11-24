"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { PillToggle } from "@/components/ui/PillToggle";
import { HABIT_GOALS, HABIT_INTERVALS, useHabitGoal, useHabitInterval, useHabitNudge } from "@/lib/habitPrefs";

const NUDGE_OPTIONS = [
  { value: "on", label: "켜기" },
  { value: "off", label: "끄기" },
] as const;

/**
 * 착석 습관 설정 버튼과 펼침 패널(#86, #90). 목표·안내 간격·화면 안내를 고른다.
 * 서기 어려운 사람은 목표를 "자세 바꾸기"로 바꿀 수 있다. 값은 브라우저에 저장한다.
 */
export function HabitPrefsButton() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [goal, setGoal] = useHabitGoal();
  const [interval, setIntervalPref] = useHabitInterval();
  const [nudge, setNudge] = useHabitNudge();

  // 바깥을 누르거나 Esc를 누르면 닫는다. Esc로 닫으면 버튼으로 초점을 돌려준다
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      btnRef.current?.focus();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-1.5 rounded-full border border-card-border bg-surface-2 px-3 text-[12px] font-semibold text-body transition-colors hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-expanded:text-heading"
      >
        <SlidersHorizontal className="size-3.5" aria-hidden />
        습관 설정
      </button>
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="착석 습관 설정"
          className="absolute right-0 top-10 z-20 flex w-[min(300px,calc(100vw-40px))] flex-col gap-3.5 rounded-xl border border-card-border bg-[rgba(14,16,18,0.94)] p-4 shadow-lg"
        >
          <Row label="목표" hint="서기 어렵다면 자세 바꾸기를 골라 주세요">
            <PillToggle options={HABIT_GOALS} value={goal} onChange={setGoal} ariaLabel="목표" />
          </Row>
          <Row label="안내 간격" hint="이 시간마다 한 번씩 안내해요">
            <PillToggle options={HABIT_INTERVALS} value={interval} onChange={setIntervalPref} ariaLabel="안내 간격" />
          </Row>
          <Row label="화면 안내" hint="끄면 시간과 숫자만 보여요">
            <PillToggle options={NUDGE_OPTIONS} value={nudge} onChange={setNudge} ariaLabel="화면 안내" />
          </Row>
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[12px] font-semibold text-heading">{label}</p>
      {children}
      <p className="text-[11px] leading-4 text-muted">{hint}</p>
    </div>
  );
}
