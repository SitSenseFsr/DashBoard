"use client";

import { ChevronDown } from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { createStoredChoice } from "@/lib/storedChoice";
import { POSTURE_IDS } from "@/api/live/types";
import type { PostureBucket } from "@/lib/accumulate";
import { AWAY_COLOR, AWAY_LABEL, formatClock, POSTURE_COLORS } from "@/lib/posture";
import { POSTURE_WORDS } from "@/lib/postureWords";
import { HabitPrefsButton } from "./habit/HabitPrefsButton";
import { SittingReport } from "./SittingReport";
import { TIMELINE_WINDOW_MS, type TimelineEntry } from "./timelineStore";

export const REPLAY_SPEEDS = [30, 60, 120] as const;

/** 착석 습관 카드의 "자세히 보기" 펼침 상태. 기본은 접힘이고 브라우저에 저장한다 */
const useHabitDetails = createStoredChoice<"open" | "closed">("sitsense.habitDetails", ["open", "closed"], "closed");

/** 리플레이 상태. null이면 실시간 */
export interface ReplayState {
  playing: boolean;
  speed: (typeof REPLAY_SPEEDS)[number];
  /** 지금 보여 주는 시각(ms) */
  t: number;
}

export interface ReplayControls {
  onStart: () => void;
  onToggle: () => void;
  onSpeed: (s: ReplayState["speed"]) => void;
  onSeek: (t: number) => void;
  onExit: () => void;
}

const UNCLASSIFIED_COLOR = "#5A6068";

function bucketColor(key: PostureBucket): string {
  if (key === "away") return AWAY_COLOR;
  if (key === "unclassified") return UNCLASSIFIED_COLOR;
  return POSTURE_COLORS[key];
}

function bucketLabel(key: PostureBucket): string {
  if (key === "away") return AWAY_LABEL;
  if (key === "unclassified") return "판단 전";
  return POSTURE_WORDS[key].noun;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}분 ${String(s).padStart(2, "0")}초` : `${s}초`;
}

/** 기록이 이보다 짧아도 축은 이 길이로 둔다(1~2초짜리 기록이 화면 전체로 늘어나지 않게) */
const MIN_SPAN_MS = 60 * 1000;
const TICK_COUNT = 6;
/** 이 간격(ms) 안에서 이어서 난 알림은 띠에 한 번만 그린다 */
const ALERT_MERGE_MS = 15 * 1000;
const KEY_STEP_MS = 10 * 1000;
const KEY_BIG_STEP_MS = 60 * 1000;

function tickLabel(ms: number): string {
  return ms < 10 * 60 * 1000 ? formatClock(ms) : `${Math.round(ms / 60000)}분`;
}

function formatTotal(sec: number): string {
  return sec >= 60 ? `${Math.round(sec / 60)}분` : `${sec}초`;
}

const clockOf = (t: number) => new Date(t).toLocaleTimeString("ko-KR", { hour12: false });

/**
 * 최근 60분 착석 습관 카드. 위쪽은 착석 습관 리포트(SittingReport, #73)이고,
 * 아래는 자세 흐름 띠(알림이 나간 시점에 세로 표시)와 착석 리플레이다.
 * 리플레이 중에는 재생 위치를 세로선으로 보이고, 띠를 누르면 그 시각으로 옮긴다.
 */
export function TimelineCard({
  entries,
  replay,
  controls,
}: {
  entries: readonly TimelineEntry[];
  replay: ReplayState | null;
  controls: ReplayControls;
}) {
  const [detailsChoice, setDetails] = useHabitDetails();
  // 리플레이 중에는 재생 막대가 안에 있으므로 늘 펼친다
  const open = detailsChoice === "open" || replay !== null;
  const first = entries[0]?.t ?? 0;
  const now = entries.length ? entries[entries.length - 1].t : 0;
  const spanMs = entries.length
    ? Math.min(TIMELINE_WINDOW_MS, Math.max(MIN_SPAN_MS, now - first + 1000))
    : TIMELINE_WINDOW_MS;
  const start = now - spanMs;
  const pct = (t: number) => ((t - start) / spanMs) * 100;
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);

  // 같은 상태가 이어진 구간으로 묶는다
  const segments: Array<{ key: PostureBucket; from: number; to: number }> = [];
  const alertTimes: number[] = [];
  const seconds = new Map<PostureBucket, number>();
  let prevAlert = false;
  for (const e of entries) {
    const last = segments[segments.length - 1];
    if (last && last.key === e.key && e.t - last.to <= 2000) last.to = e.t;
    else segments.push({ key: e.key, from: e.t - 1000, to: e.t });
    if (e.alert && !prevAlert) alertTimes.push(e.t);
    prevAlert = e.alert;
    seconds.set(e.key, (seconds.get(e.key) ?? 0) + 1);
  }
  // 가까운 알림은 띠에 한 번만 그린다. 알림 횟수 통계는 합치지 않고 그대로 센다
  const alertMarks = alertTimes.filter((t, i) => i === 0 || t - alertTimes[i - 1] > ALERT_MERGE_MS);
  const legend = ([...POSTURE_IDS, "unclassified", "away"] as PostureBucket[]).filter(
    (k) => (seconds.get(k) ?? 0) > 0,
  );

  const describe = (t: number): string => {
    const seg = segments.find((x) => t >= x.from && t <= x.to);
    if (!seg) return clockOf(t);
    return `${clockOf(t)} · ${bucketLabel(seg.key)} · 이 상태 ${formatDuration(Math.round((seg.to - seg.from) / 1000))}`;
  };
  const timeAt = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(now, Math.max(first, start + ((e.clientX - r.left) / r.width) * spanMs));
  };
  const cursor = replay?.t ?? now;
  const readoutT = hoverT ?? (replay ? replay.t : focused ? now : null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!entries.length) return;
    const step = e.shiftKey ? KEY_BIG_STEP_MS : KEY_STEP_MS;
    const target =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? cursor - step
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? cursor + step
          : e.key === "Home"
            ? first
            : e.key === "End"
              ? now
              : null;
    if (target === null) return;
    e.preventDefault();
    controls.onSeek(Math.min(now, Math.max(first, target)));
  };

  return (
    <section
      aria-labelledby="h-timeline"
      className="flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="h-timeline" className="text-[17px] font-semibold text-heading">
          최근 1시간, 이렇게 앉았어요
        </h2>
        <HabitPrefsButton />
      </div>

      <SittingReport entries={entries} alerts={alertTimes.length} open={open} />

      {open ? (
        <>
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 border-t border-card-border pt-4">
          <h3 className="text-[14px] font-semibold text-body">자세 흐름</h3>
        </div>

        <ReplayBar entries={entries} replay={replay} controls={controls} now={now} />

        <div className="relative pt-3">
          <div
            role="slider"
            tabIndex={entries.length ? 0 : -1}
            aria-label="자세 기록 위치. 방향키로 10초씩, Shift와 방향키로 1분씩 움직입니다"
            aria-valuemin={first}
            aria-valuemax={now}
            aria-valuenow={Math.min(now, Math.max(first, cursor))}
            aria-valuetext={entries.length ? describe(cursor) : "기록 없음"}
            aria-disabled={!entries.length}
            className="relative h-9 cursor-pointer overflow-hidden rounded-[4px] bg-track focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
            onClick={(e: MouseEvent<HTMLDivElement>) => entries.length && controls.onSeek(timeAt(e))}
            onPointerMove={(e) => entries.length && setHoverT(timeAt(e))}
            onPointerLeave={() => setHoverT(null)}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          >
            {entries.length === 0 ? (
              <span className="absolute inset-0 flex items-center justify-center text-[12px] text-muted">
                아직 기록이 없습니다. 서버에 연결해 앉으면 여기에 쌓입니다.
              </span>
            ) : null}
            {segments.map((x) => (
              <div
                key={x.from}
                className="absolute inset-y-0"
                style={{
                  left: `${Math.max(0, pct(x.from))}%`,
                  width: `${Math.max(0.15, pct(x.to) - Math.max(0, pct(x.from)))}%`,
                  background: bucketColor(x.key),
                }}
              />
            ))}
            {alertMarks.map((t) => (
              <div
                key={t}
                className="absolute inset-y-0 -ml-px w-[3px] bg-warning shadow-[0_0_0_1px_rgba(14,16,18,0.7)]"
                style={{ left: `${pct(t)}%` }}
                aria-hidden
              />
            ))}
          </div>
          {replay ? (
            <div
              className="pointer-events-none absolute top-1 -ml-px h-[44px] w-0.5 rounded-[1px] bg-heading shadow-[0_0_0_2px_rgba(14,16,18,0.6)]"
              style={{ left: `${pct(replay.t)}%` }}
              aria-hidden
            />
          ) : null}
        </div>
        <div className="flex justify-between font-mono text-[11px] text-muted" aria-hidden>
          {Array.from({ length: TICK_COUNT + 1 }, (_, i) => (
            <span key={i}>{i === TICK_COUNT ? "지금" : `−${tickLabel((spanMs * (TICK_COUNT - i)) / TICK_COUNT)}`}</span>
          ))}
        </div>
        <p className="min-h-[18px] text-[13px] text-heading" aria-hidden>
          {readoutT !== null && entries.length ? (
            describe(readoutT)
          ) : (
            <span className="text-muted">띠에 마우스를 올리거나 누르면 그 시각의 자세를 볼 수 있습니다.</span>
          )}
        </p>

        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-body">
          {legend.map((k) => (
            <li key={k}>
              <Key color={bucketColor(k)}>
                {bucketLabel(k)}
                <span className="font-mono text-muted">· {formatTotal(seconds.get(k) ?? 0)}</span>
              </Key>
            </li>
          ))}
          {alertMarks.length ? (
            <li>
              <Key color="var(--color-warning)" bar>
                자세 알림
              </Key>
            </li>
          ) : null}
        </ul>
        </>
      ) : null}

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setDetails(open ? "closed" : "open")}
        disabled={replay !== null}
        className="flex h-11 items-center justify-center gap-1.5 rounded-[12px] bg-surface-2 text-[14px] font-medium text-body transition-colors hover:bg-chip hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading disabled:opacity-50"
      >
        {open ? "간단히 보기" : "자세히 보기"}
        <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
    </section>
  );
}

function Key({ color, bar, children }: { color: string; bar?: boolean; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={bar ? "h-3 w-[3px] rounded-[1px]" : "size-3 rounded-[3px]"} style={{ background: color }} />
      {children}
    </span>
  );
}

function ReplayBar({
  entries,
  replay,
  controls,
  now,
}: {
  entries: readonly TimelineEntry[];
  replay: ReplayState | null;
  controls: ReplayControls;
  now: number;
}) {
  const first = entries[0]?.t ?? 0;
  const enough = entries.length >= 5;
  if (!replay) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!enough}
          onClick={controls.onStart}
          className="flex h-9 items-center gap-2 rounded-[10px] border border-card-border px-3.5 text-[13px] font-medium text-heading hover:bg-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading disabled:cursor-not-allowed disabled:text-muted"
        >
          <PlayIcon /> 착석 리플레이
        </button>
        <span className="text-[12px] text-muted">
          {enough
            ? `기록된 ${formatClock(now - first)}을 빨리 감아 아바타로 다시 봅니다`
            : "기록이 몇 초 더 쌓이면 리플레이할 수 있습니다"}
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-card-border bg-surface-2 px-3 py-2">
      <button
        type="button"
        onClick={controls.onToggle}
        aria-label={replay.playing ? "일시정지" : "재생"}
        className="flex size-9 items-center justify-center rounded-[8px] bg-chip text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
      >
        {replay.playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div role="group" aria-label="재생 속도" className="flex gap-1 rounded-[8px] border border-card-border p-0.5">
        {REPLAY_SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={replay.speed === s}
            onClick={() => controls.onSpeed(s)}
            className="h-8 rounded-[6px] px-2.5 font-mono text-[12px] text-body hover:text-heading aria-pressed:bg-chip aria-pressed:text-heading"
          >
            {s}×
          </button>
        ))}
      </div>
      <input
        type="range"
        aria-label="재생 위치"
        min={first}
        max={now}
        step={1000}
        value={Math.min(now, Math.max(first, replay.t))}
        onChange={(e) => controls.onSeek(Number(e.target.value))}
        className="h-[22px] min-w-[160px] flex-1 accent-[#d9dde2]"
      />
      <span className="font-mono text-[13px] text-heading">−{formatClock(now - replay.t)}</span>
      <button
        type="button"
        onClick={controls.onExit}
        className="h-9 rounded-[10px] border border-card-border px-3 text-[13px] font-medium text-body hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
      >
        실시간으로
      </button>
    </div>
  );
}

function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M7 4.5v15l13-7.5z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
    </svg>
  );
}
