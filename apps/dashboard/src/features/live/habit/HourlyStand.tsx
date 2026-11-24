"use client";

import { Check } from "lucide-react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useHabitGoal, useHabitNudge } from "@/lib/habitPrefs";
import { dayKey, mergeDay, parseDay, readRaw, storageKey, subscribe, writeRaw } from "@/lib/hourlyStand";
import { BREAK_MIN_SEC, POSTURE_HOLD_SEC, type SittingEntry } from "@/lib/sittingStats";

/** 칩은 최근 이만큼의 시만 보인다 */
const MAX_CHIPS = 12;
/** 이 분이 지나도 못 채웠으면 정시 전에 한 번 안내한다 */
const NUDGE_MINUTE = 50;

/**
 * 시간마다 일어서기(#86). 정시부터 지금까지 한 번 일어났는지(또는 자세를 바꿨는지)와
 * 오늘 채운 시를 칩으로 보인다. 정시 10분 전까지 못 채웠으면 한 번 안내한다. 생활 습관 안내다.
 */
export function HourlyStand({ entries }: { entries: readonly SittingEntry[] }) {
  const [goal] = useHabitGoal();
  const [nudgeOn] = useHabitNudge();
  const now = entries.length ? entries[entries.length - 1].t : null;
  const today = now === null ? "" : dayKey(now);
  const key = storageKey(today);
  const raw = useSyncExternalStore(
    subscribe,
    () => (today ? readRaw(key) : null),
    () => null,
  );
  const day = useMemo(() => mergeDay(parseDay(raw), entries, today), [raw, entries, today]);
  const merged = JSON.stringify(day);

  // 60분 기록이 밀려나기 전에 채운 시를 오늘 날짜 아래에 모아 둔다
  useEffect(() => {
    if (today && merged !== raw) writeRaw(key, merged);
  }, [today, key, merged, raw]);

  if (now === null) return null;
  const d = new Date(now);
  const hour = d.getHours();
  const minute = d.getMinutes();
  const hours = goal === "stand" ? day.stand : day.move;
  const metNow = hours.includes(hour);
  const from = Math.max(day.first ?? hour, hour - MAX_CHIPS + 1);
  const chips = Array.from({ length: hour - from + 1 }, (_, i) => from + i);
  const leftMin = Math.ceil((new Date(now).setMinutes(60, 0, 0) - now) / 60000);
  const stand = goal === "stand";

  const title = metNow
    ? stand ? "이번 시간에 일어났어요" : "이번 시간에 자세를 바꿨어요"
    : stand ? "아직 일어나지 않았어요" : "아직 같은 자세예요";
  const body =
    !metNow && nudgeOn === "on" && minute >= NUDGE_MINUTE
      ? `정시까지 ${leftMin}분 남았어요. ${stand ? "잠깐 일어나 볼까요" : "잠깐 자세를 바꿔 볼까요"}`
      : metNow
        ? "다음 정시부터 다시 셉니다."
        : stand
          ? `한 시간에 한 번, ${BREAK_MIN_SEC}초 넘게 자리에서 일어나면 채워져요.`
          : `한 시간에 한 번, 다른 자세로 ${POSTURE_HOLD_SEC}초 넘게 앉으면 채워져요.`;

  return (
    <section
      aria-label={stand ? "시간마다 일어서기" : "시간마다 자세 바꾸기"}
      className="flex flex-col gap-3 rounded-[12px] border border-card-border bg-surface-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-center gap-3">
        <HourMark met={metNow} progress={(minute * 60 + d.getSeconds()) / 3600} />
        <div className="min-w-0">
          <p className="text-[12px] text-muted">이번 시간 · {hour}시</p>
          <p className="text-[14px] font-semibold leading-5 text-heading">{title}</p>
          <p className="text-[12px] leading-5 text-body" aria-live="polite">
            {body}
          </p>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 sm:items-end">
        <ul className="flex flex-wrap gap-1.5 sm:justify-end" aria-label="오늘 시간별 기록">
          {chips.map((h) => {
            const met = hours.includes(h);
            return (
              <li
                key={h}
                aria-label={`${h}시 ${met ? "채움" : "아직"}`}
                className={`rounded-full border px-2 py-0.5 font-mono text-[11px] leading-4 transition-colors duration-300 motion-reduce:transition-none ${
                  met
                    ? "border-success/40 bg-success-soft text-success"
                    : h === hour
                      ? "border-dashed border-card-border text-muted"
                      : "border-transparent bg-chip text-muted"
                }`}
              >
                {h}시
              </li>
            );
          })}
        </ul>
        <p className="text-[12px] text-muted">
          오늘 <span className="font-mono text-heading">{hours.length}</span>시간 채움
        </p>
      </div>
    </section>
  );
}

/** 채웠으면 체크, 아니면 이번 시간이 지난 만큼 차는 작은 고리 */
function HourMark({ met, progress }: { met: boolean; progress: number }) {
  if (met) {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-success-soft text-success" aria-hidden>
        <Check className="size-[18px]" strokeWidth={2.5} />
      </span>
    );
  }
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 36 36" className="size-9 shrink-0" aria-hidden>
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-track)" strokeWidth="4" />
      <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke="var(--color-muted)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${c * progress} ${c}`}
        transform="rotate(-90 18 18)"
        className="transition-[stroke-dasharray] duration-700 motion-reduce:transition-none"
      />
    </svg>
  );
}
