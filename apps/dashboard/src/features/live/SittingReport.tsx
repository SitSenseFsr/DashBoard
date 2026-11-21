"use client";

import { POSTURE_IDS } from "@/api/live/types";
import { POSTURE_COLORS } from "@/lib/posture";
import { POSTURE_WORDS } from "@/lib/postureWords";
import { intervalMs, useHabitGoal, useHabitInterval, useHabitNudge } from "@/lib/habitPrefs";
import { LONG_SIT_MS, POSTURE_HOLD_SEC, sittingStats, type SittingEntry } from "@/lib/sittingStats";
import { HabitInsights } from "./habit/HabitInsights";
import { HourlyStand } from "./habit/HourlyStand";

const RING_GOOD = "#38e0c8";
const RING_SOON = "#e0b23a";
const RING_OVER = "var(--color-warning)";
const UNCLASSIFIED_COLOR = "#5A6068";

/** 초 → "12분", "1시간 5분", "45초" */
function minutes(sec: number): string {
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}분`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

/**
 * 마지막으로 자세를 바꾼 뒤 지금까지 앉아 있는 시간(초). 목표가 "자세 바꾸기"일 때 고리가 이 값을 쓴다.
 * 새 자세가 POSTURE_HOLD_SEC 이상 이어지면 바꾼 것으로 보고 그 자세가 시작된 때부터 다시 센다.
 * 일어났다 다시 앉으면 새로 세도록 이번에 이어 앉은 시간(boutSec)을 넘지 않게 한다.
 */
function samePostureSec(entries: readonly SittingEntry[], boutSec: number): number {
  let since = 0;
  let stable: string | null = null;
  let cand: string | null = null;
  let candRun = 0;
  for (const e of entries) {
    since++;
    if (e.key === "away") {
      cand = null;
      candRun = 0;
      continue;
    }
    if (e.key === "unclassified") continue;
    if (e.key === cand) candRun++;
    else {
      cand = e.key;
      candRun = 1;
    }
    if (candRun === POSTURE_HOLD_SEC && cand !== stable) {
      stable = cand;
      since = POSTURE_HOLD_SEC;
    }
  }
  return Math.min(since, boutSec);
}

/**
 * 최근 60분 착석 습관(#73). 이번에 이어 앉은 시간을 안내 간격 고리로 보이고,
 * 앉은 시간·가장 길게 이어 앉은 시간·일어난 횟수·자세를 바꾼 횟수·바른 자세 비율을 보인다.
 * 습관 설정(#86)에 따라 목표(일어서기/자세 바꾸기), 안내 간격, 화면 안내를 바꾼다.
 * 생활 습관 안내이고 건강 진단이 아니다.
 */
export function SittingReport({ entries, alerts, open }: { entries: readonly SittingEntry[]; alerts: number; open: boolean }) {
  const [goal] = useHabitGoal();
  const [interval] = useHabitInterval();
  const [nudgeOn] = useHabitNudge();
  const s = sittingStats(entries);
  const classified = POSTURE_IDS.reduce((a, id) => a + s.share[id], 0);
  const baseline = classified ? Math.round((s.share.P0 / classified) * 100) : null;
  const move = goal === "move";
  const limitSec = intervalMs(interval) / 1000;
  const limitLabel = minutes(limitSec);
  // 고리가 재는 시간: 일어서기는 이번에 이어 앉은 시간, 자세 바꾸기는 같은 자세로 앉은 시간
  const ringSec = move ? samePostureSec(entries, s.currentBoutSec) : s.currentBoutSec;
  const ringName = move ? "같은 자세로 앉은 시간" : "이번에 이어 앉은 시간";
  const progress = Math.min(1, ringSec / limitSec);
  const over = ringSec >= limitSec;
  const ringColor = over ? RING_OVER : progress >= 0.7 ? RING_SOON : RING_GOOD;
  const left = Math.max(0, limitSec - ringSec);
  // 안내 간격을 넘게 이어 앉은 구간 수. 30분은 sittingStats가 센 값을 쓰고, 60분은 최근 60분 창에
  // 많아야 한 번 들어가므로 가장 긴 구간으로 센다
  const longBouts =
    limitSec * 1000 === LONG_SIT_MS ? s.longBouts : s.longestBoutSec >= limitSec ? 1 : 0;

  const nudge = !entries.length
    ? { title: "기록을 모으는 중이에요", body: "앉아 있는 동안 1초마다 쌓입니다." }
    : s.currentBoutSec === 0
      ? { title: "자리를 비웠어요", body: `다시 앉으면 ${move ? "같은 자세로 앉은" : "이어 앉은"} 시간을 새로 셉니다.` }
      : move
        ? over
          ? { title: "같은 자세로 오래 있었어요. 자세를 바꿔 보세요", body: "몸을 조금씩 자주 움직여 주는 것이 좋은 습관이에요." }
          : { title: `${minutes(left)} 뒤에 한 번 자세를 바꿔 보세요`, body: `${limitLabel}마다 자세를 바꾸는 습관을 돕습니다.` }
        : over
          ? { title: `${limitLabel} 넘게 앉아 있어요`, body: "잠깐 일어나 몇 걸음 걸어 보세요. 자주 끊어 앉는 것이 좋은 습관이에요." }
          : { title: `${minutes(left)} 뒤에 한 번 일어나 보세요`, body: `${limitLabel}마다 잠깐 일어나는 습관을 돕습니다.` };

  return (
    <div className="flex flex-col gap-4">
      {/* 처음 보이는 것: 고리와 한 문장, 핵심 숫자 셋. 나머지는 "자세히 보기" 안에 둔다(#55) */}
      <div className="flex flex-col gap-4 rounded-[16px] bg-surface-2 p-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Ring progress={progress} color={ringColor} label={minutes(ringSec)} name={ringName} limit={limitLabel} />
          <div className="min-w-0">
            <p className="text-[12px] text-muted">{ringName}</p>
            {nudgeOn === "on" ? (
              <>
                <p className="mt-0.5 text-[16px] font-semibold leading-6 text-heading">{nudge.title}</p>
                <p className="mt-1 text-[12px] leading-5 text-body">{nudge.body}</p>
              </>
            ) : (
              // 화면 안내를 끄면 권하는 말 없이 시간과 기준만 보인다
              <p className="mt-0.5 text-[12px] leading-5 text-body">
                <span className="font-mono text-[16px] font-semibold text-heading">{minutes(ringSec)}</span>
                <span className="text-muted"> / {limitLabel}</span>
              </p>
            )}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-3 border-t border-card-border pt-3 sm:w-[300px] sm:flex-none sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <Stat label="앉은 시간" value={minutes(s.seatedSec)} />
          <Stat label="일어난 횟수" value={`${s.standUps}번`} />
          <Stat label="자세 바꿈" value={`${s.postureChanges}번`} />
        </dl>
      </div>

      <HourlyStand entries={entries} />

      {open ? (
        <>
          <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Tile
              label="가장 길게 이어 앉음"
              value={minutes(s.longestBoutSec)}
              hint={longBouts ? `${limitLabel} 넘은 적 ${longBouts}번` : `${limitLabel} 넘은 적 없음`}
              warn={longBouts > 0}
            />
            <Tile label="바른 자세 비율" value={baseline === null ? "—" : `${baseline}%`} hint="참고용" />
            <Tile label="자세 알림" value={`${alerts}번`} hint="오래 이어진 자세" />
          </dl>

          <PostureShare share={s.share} total={s.seatedSec} />

          <HabitInsights entries={entries} />

          <p className="text-[11px] leading-4 text-muted">
            자주 일어나고 자세를 자주 바꾸도록 돕는 습관 기록입니다. 건강 상태를 진단하지 않습니다. 이 브라우저가 연결된 동안의 기록입니다.
          </p>
        </>
      ) : null}
    </div>
  );
}

function Ring({
  progress,
  color,
  label,
  name,
  limit,
}: {
  progress: number;
  color: string;
  label: string;
  name: string;
  limit: string;
}) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="size-[104px] shrink-0" role="img" aria-label={`${name} ${label}, ${limit} 기준 ${Math.round(progress * 100)}%`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-track)" strokeWidth="9" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${c * progress} ${c}`}
        transform="rotate(-90 50 50)"
        className="motion-safe:transition-[stroke-dasharray,stroke] motion-safe:duration-700 motion-safe:ease-out"
      />
      <text x="50" y="49" textAnchor="middle" className="fill-heading font-mono text-[17px] font-semibold">
        {label}
      </text>
      <text x="50" y="66" textAnchor="middle" className="fill-[#8c9298] text-[10px]">
        / {limit}
      </text>
    </svg>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="truncate text-[12px] text-muted">{label}</dt>
      <dd className="font-mono text-[18px] font-semibold text-heading">{value}</dd>
    </div>
  );
}

function Tile({ label, value, hint, warn }: { label: string; value: string; hint: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-1 rounded-[12px] border border-card-border bg-surface-2 px-3.5 py-3">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className={`font-mono text-[20px] font-semibold leading-7 ${warn ? "text-warning" : "text-heading"}`}>{value}</dd>
      <dd className="text-[11px] text-muted">{hint}</dd>
    </div>
  );
}

/** 앉아 있던 시간을 자세별로 나눈 막대 */
function PostureShare({ share, total }: { share: Record<string, number>; total: number }) {
  const parts = [
    ...POSTURE_IDS.map((id) => ({ key: id, label: POSTURE_WORDS[id].noun, color: POSTURE_COLORS[id], sec: share[id] })),
    { key: "unclassified", label: "판단 전", color: UNCLASSIFIED_COLOR, sec: share.unclassified },
  ].filter((p) => p.sec > 0);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-muted">앉아 있던 시간의 자세</p>
      <div className="flex h-3 overflow-hidden rounded-full bg-track" aria-hidden>
        {parts.map((p) => (
          <span key={p.key} style={{ width: `${(p.sec / Math.max(1, total)) * 100}%`, background: p.color }} title={`${p.label} ${minutes(p.sec)}`} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-body">
        {parts.length ? (
          parts.map((p) => (
            <li key={p.key} className="flex items-center gap-1.5">
              <i className="size-2.5 rounded-full" style={{ background: p.color }} />
              {p.label}
              <span className="font-mono text-muted">{Math.round((p.sec / Math.max(1, total)) * 100)}%</span>
            </li>
          ))
        ) : (
          <li className="text-muted">아직 앉은 기록이 없어요</li>
        )}
      </ul>
    </div>
  );
}
