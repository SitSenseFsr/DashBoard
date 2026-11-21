"use client";

import { Footprints, Shuffle } from "lucide-react";
import type { ReactNode } from "react";
import { habitInsights, type BreakBuckets } from "@/lib/habitInsights";
import { useHabitNudge } from "@/lib/habitPrefs";
import { POSTURE_COLORS } from "@/lib/posture";
import { POSTURE_WORDS } from "@/lib/postureWords";
import { sittingStats, type SittingEntry } from "@/lib/sittingStats";

/** 이만큼 같은 자세가 이어지면 잠깐 움직여 보자고 안내한다 */
const HOLD_NUDGE_SEC = 10 * 60;
/** 10분당 바꾼 횟수는 이만큼은 앉아 있어야 보인다. 너무 짧으면 값이 크게 흔들린다 */
const RATE_MIN_SEATED_SEC = 60;

const BREAK_PARTS: Array<{ key: keyof BreakBuckets; label: string; hint: string; color: string }> = [
  { key: "short", label: "짧은 휴식", hint: "1분 미만", color: "var(--color-muted)" },
  { key: "normal", label: "보통", hint: "1~5분", color: "var(--color-primary)" },
  { key: "enough", label: "충분한 휴식", hint: "5분 이상", color: "var(--color-success)" },
];

/** 초 → "45초", "2분 10초", "12분" */
function duration(sec: number): string {
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s && m < 10 ? `${m}분 ${s}초` : `${m}분`;
}

/**
 * 자세 다양성과 휴식 품질(#88). 바른 자세를 채점하지 않고, 자세를 얼마나 자주 바꿨는지와
 * 일어났을 때 얼마나 쉬었는지를 보인다. 생활 습관 안내이고 건강 진단이 아니다.
 */
export function HabitInsights({ entries }: { entries: readonly SittingEntry[] }) {
  const [nudge] = useHabitNudge();
  const h = habitInsights(entries);
  const s = sittingStats(entries);
  const rate = s.seatedSec >= RATE_MIN_SEATED_SEC ? (s.postureChanges / s.seatedSec) * 600 : null;
  const holdNudge = nudge === "on" && h.currentHold && h.currentHold.sec >= HOLD_NUDGE_SEC ? h.currentHold : null;
  const totalBreaks = h.breaks.short + h.breaks.normal + h.breaks.enough;

  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <Panel icon={<Shuffle className="size-4" aria-hidden />} title="자세 다양성" sub="자주 바꿀수록 좋아요">
        <div className="flex flex-col gap-1">
          <p className="text-[12px] text-muted">한 자세로 가장 오래</p>
          {h.longestHold ? (
            <p className="flex min-w-0 items-center gap-2">
              <span className="font-mono text-[20px] font-semibold leading-7 text-heading">{duration(h.longestHold.sec)}</span>
              <i className="size-2.5 shrink-0 rounded-full" style={{ background: POSTURE_COLORS[h.longestHold.id] }} aria-hidden />
              <span className="truncate text-[12px] text-body">{POSTURE_WORDS[h.longestHold.id].noun}</span>
            </p>
          ) : (
            <p className="font-mono text-[20px] font-semibold leading-7 text-heading">—</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-[12px] text-muted">앉은 10분마다 자세를 바꾼 횟수</p>
          <p className="font-mono text-[20px] font-semibold leading-7 text-heading">{rate === null ? "—" : `${rate.toFixed(1)}번`}</p>
        </div>
        {holdNudge ? (
          <p className="rounded-[10px] bg-warning-soft px-3 py-2 text-[12px] leading-5 text-warning" role="status">
            같은 자세로 <span className="font-mono">{Math.floor(holdNudge.sec / 60)}</span>분 있었어요. 잠깐 움직여 볼까요
          </p>
        ) : null}
      </Panel>

      <Panel icon={<Footprints className="size-4" aria-hidden />} title="휴식 품질" sub="일어났을 때 얼마나 쉬었는지">
        {totalBreaks ? (
          <>
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-track" aria-hidden>
              {BREAK_PARTS.filter((p) => h.breaks[p.key] > 0).map((p) => (
                <span
                  key={p.key}
                  className="motion-safe:transition-[width] motion-safe:duration-500"
                  style={{ width: `${(h.breaks[p.key] / totalBreaks) * 100}%`, background: p.color }}
                />
              ))}
            </div>
            <ul className="flex flex-col gap-1 text-[12px] text-body">
              {BREAK_PARTS.map((p) => (
                <li key={p.key} className="flex items-center gap-1.5">
                  <i className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
                  {p.label}
                  <span className="text-muted">{p.hint}</span>
                  <span className="ml-auto font-mono text-heading">{h.breaks[p.key]}번</span>
                </li>
              ))}
            </ul>
            {h.lastBreakSec !== null ? (
              <p className="text-[12px] text-muted">
                마지막 휴식 <span className="font-mono text-body">{duration(h.lastBreakSec)}</span>
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-[12px] leading-5 text-muted">아직 일어난 기록이 없어요</p>
        )}
      </Panel>
    </div>
  );
}

function Panel({ icon, title, sub, children }: { icon: ReactNode; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-card-border bg-surface-2 px-3.5 py-3">
      <header className="flex items-center gap-2">
        <span className="text-muted">{icon}</span>
        <h3 className="text-[13px] font-semibold text-heading">{title}</h3>
        <span className="ml-auto truncate text-[11px] text-muted">{sub}</span>
      </header>
      {children}
    </section>
  );
}
