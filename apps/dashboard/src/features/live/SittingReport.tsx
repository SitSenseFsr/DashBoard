"use client";

import { POSTURE_IDS } from "@/api/live/types";
import { POSTURE_COLORS } from "@/lib/posture";
import { POSTURE_WORDS } from "@/lib/postureWords";
import { LONG_SIT_MS, sittingStats, type SittingEntry } from "@/lib/sittingStats";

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
 * 최근 60분 착석 습관(#73). 이번에 이어 앉은 시간을 30분 고리로 보이고,
 * 앉은 시간·가장 길게 이어 앉은 시간·일어난 횟수·자세를 바꾼 횟수·바른 자세 비율을 보인다.
 * 생활 습관 안내이고 건강 진단이 아니다.
 */
export function SittingReport({ entries, alerts }: { entries: readonly SittingEntry[]; alerts: number }) {
  const s = sittingStats(entries);
  const classified = POSTURE_IDS.reduce((a, id) => a + s.share[id], 0);
  const baseline = classified ? Math.round((s.share.P0 / classified) * 100) : null;
  const longSitSec = LONG_SIT_MS / 1000;
  const progress = Math.min(1, s.currentBoutSec / longSitSec);
  const over = s.currentBoutSec >= longSitSec;
  const ringColor = over ? RING_OVER : progress >= 0.7 ? RING_SOON : RING_GOOD;
  const left = Math.max(0, longSitSec - s.currentBoutSec);

  const nudge = !entries.length
    ? { title: "기록을 모으는 중이에요", body: "앉아 있는 동안 1초마다 쌓입니다." }
    : s.currentBoutSec === 0
      ? { title: "자리를 비웠어요", body: "다시 앉으면 이어 앉은 시간을 새로 셉니다." }
      : over
        ? { title: "30분 넘게 앉아 있어요", body: "잠깐 일어나 몇 걸음 걸어 보세요. 자주 끊어 앉는 것이 좋은 습관이에요." }
        : { title: `${minutes(left)} 뒤에 한 번 일어나 보세요`, body: "30분마다 잠깐 일어나는 습관을 돕습니다." };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="flex items-center gap-4 rounded-[16px] border border-card-border bg-surface-2 p-4">
          <Ring progress={progress} color={ringColor} label={minutes(s.currentBoutSec)} />
          <div className="min-w-0">
            <p className="text-[12px] text-muted">이번에 이어 앉은 시간</p>
            <p className="mt-0.5 text-[16px] font-semibold leading-6 text-heading">{nudge.title}</p>
            <p className="mt-1 text-[12px] leading-5 text-body">{nudge.body}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <Tile label="앉은 시간" value={minutes(s.seatedSec)} hint={`기록된 ${minutes(s.coveredSec)} 중`} />
          <Tile
            label="가장 길게 이어 앉음"
            value={minutes(s.longestBoutSec)}
            hint={s.longBouts ? `30분 넘은 적 ${s.longBouts}번` : "30분 넘은 적 없음"}
            warn={s.longBouts > 0}
          />
          <Tile label="일어난 횟수" value={`${s.standUps}번`} hint="5초 넘게 자리를 비운 횟수" />
          <Tile label="자세를 바꾼 횟수" value={`${s.postureChanges}번`} hint="3초 넘게 이어진 새 자세" />
          <Tile label="바른 자세 비율" value={baseline === null ? "—" : `${baseline}%`} hint="참고용" />
          <Tile label="자세 알림" value={`${alerts}번`} hint="오래 이어진 자세" />
        </dl>
      </div>

      <PostureShare share={s.share} total={s.seatedSec} />

      <p className="text-[11px] leading-4 text-muted">
        자주 일어나고 자세를 자주 바꾸도록 돕는 습관 기록입니다. 건강 상태를 진단하지 않습니다. 이 브라우저가 연결된 동안의 기록입니다.
      </p>
    </div>
  );
}

function Ring({ progress, color, label }: { progress: number; color: string; label: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="size-[104px] shrink-0" role="img" aria-label={`이번에 이어 앉은 시간 ${label}, 30분 기준 ${Math.round(progress * 100)}%`}>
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
        style={{ transition: "stroke-dasharray 0.8s ease, stroke 0.4s" }}
      />
      <text x="50" y="49" textAnchor="middle" className="fill-heading font-mono text-[17px] font-semibold">
        {label}
      </text>
      <text x="50" y="66" textAnchor="middle" className="fill-[#8c9298] text-[10px]">
        / 30분
      </text>
    </svg>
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
