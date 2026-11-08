"use client";

import { useLiveSeconds } from "@/api/live";
import { POSTURE_IDS, POSTURE_LABELS } from "@/api/live/types";
import type { PostureBucket } from "@/lib/accumulate";
import { AWAY_COLOR, AWAY_LABEL, POSTURE_COLORS } from "@/lib/posture";
import { TIMELINE_WINDOW_MS, useRecentTimeline } from "./timelineStore";

const UNCLASSIFIED_COLOR = "#5A6068";
const TICKS = ["−60분", "−50", "−40", "−30", "−20", "−10", "지금"];

function bucketColor(key: PostureBucket): string {
  if (key === "away") return AWAY_COLOR;
  if (key === "unclassified") return UNCLASSIFIED_COLOR;
  return POSTURE_COLORS[key];
}

function bucketLabel(key: PostureBucket): string {
  if (key === "away") return AWAY_LABEL;
  if (key === "unclassified") return "분류 전";
  return POSTURE_LABELS[key];
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}분 ${String(s).padStart(2, "0")}초` : `${s}초`;
}

/** 최근 60분 동안의 자세를 색 띠로 그리고, 알림이 나간 시점에 세로 표시를 한다 */
export function TimelineCard() {
  const { lastSecond } = useLiveSeconds();
  const entries = useRecentTimeline(lastSecond);
  const now = entries.length ? entries[entries.length - 1].t : 0;
  const start = now - TIMELINE_WINDOW_MS;
  const pct = (t: number) => ((t - start) / TIMELINE_WINDOW_MS) * 100;

  // 같은 상태가 이어진 구간으로 묶는다
  const segments: Array<{ key: PostureBucket; from: number; to: number }> = [];
  const alertMarks: number[] = [];
  let prevAlert = false;
  let keep = 0;
  let seated = 0;
  let longest = { sec: 0, key: null as PostureBucket | null };
  let run = { sec: 0, key: null as PostureBucket | null };
  for (const e of entries) {
    const last = segments[segments.length - 1];
    if (last && last.key === e.key && e.t - last.to <= 2000) last.to = e.t;
    else segments.push({ key: e.key, from: e.t - 1000, to: e.t });
    if (e.alert && !prevAlert) alertMarks.push(e.t);
    prevAlert = e.alert;
    if (e.key !== "away") seated++;
    if (e.key === "P0") keep++;
    const deviating = e.key !== "away" && e.key !== "P0" && e.key !== "unclassified";
    run = deviating ? { sec: run.key === e.key ? run.sec + 1 : 1, key: e.key } : { sec: 0, key: null };
    if (run.sec > longest.sec) longest = { ...run };
  }

  return (
    <section
      aria-labelledby="h-timeline"
      className="flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="h-timeline" className="text-[17px] font-semibold text-heading">
            최근 60분 자세 기록
          </h2>
          <p className="text-[12px] text-muted">
            세로 표시는 기준 자세 이탈로 알림이 나간 시점입니다. 이 브라우저가 연결된 동안의 기록입니다.
          </p>
        </div>
        <dl className="flex flex-wrap gap-6">
          <Stat label="기준 자세 유지" value={seated ? `${Math.round((keep / seated) * 100)}%` : "—"} />
          <Stat label="이탈 알림" value={`${alertMarks.length}회`} />
          <Stat
            label="최장 이탈"
            value={longest.key ? `${formatDuration(longest.sec)} ${longest.key}` : "—"}
          />
        </dl>
      </div>

      <div className="relative pt-3">
        <div className="relative h-8 overflow-hidden rounded-[4px] bg-track">
          {segments.map((s) => (
            <div
              key={s.from}
              className="absolute inset-y-0"
              style={{
                left: `${Math.max(0, pct(s.from))}%`,
                width: `${Math.max(0.15, pct(s.to) - Math.max(0, pct(s.from)))}%`,
                background: bucketColor(s.key),
              }}
              title={`${bucketLabel(s.key)} · ${formatDuration(Math.round((s.to - s.from) / 1000))}`}
            />
          ))}
        </div>
        {alertMarks.map((t) => (
          <div
            key={t}
            className="absolute top-0 -ml-px h-[50px] w-0.5 rounded-[1px] bg-warning"
            style={{ left: `${pct(t)}%` }}
            aria-hidden
          />
        ))}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-muted">
        {TICKS.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>

      <div className="flex flex-wrap gap-4 text-[12px] text-body">
        {POSTURE_IDS.map((id) => (
          <Key key={id} color={POSTURE_COLORS[id]}>
            <b className="font-mono">{id}</b>
            {POSTURE_LABELS[id]}
          </Key>
        ))}
        <Key color={UNCLASSIFIED_COLOR}>분류 전</Key>
        <Key color={AWAY_COLOR}>{AWAY_LABEL}</Key>
        <Key color="var(--color-warning)" bar>
          알림 발송
        </Key>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="font-mono text-[20px] font-semibold text-heading">{value}</dd>
    </div>
  );
}

function Key({ color, bar, children }: { color: string; bar?: boolean; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={bar ? "h-3 w-0.5 rounded-[1px]" : "size-3 rounded-[3px]"} style={{ background: color }} />
      {children}
    </span>
  );
}
