"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { DEFAULT_SENSOR_LAYOUT, useLiveFrames, useLiveSeconds } from "@/api/live";
import type { FrameMessage, SensorPosition } from "@/api/live/types";
import { Sparkline } from "@/components/charts";
import { HEAT_GRADIENT_CSS, heatColor } from "@/lib/heatColor";
import { setSetting } from "@/lib/settings";

/**
 * 개발자용 센서 원시값 화면(메뉴에 없고 개발자 도구에서 들어온다).
 * 서버가 보내는 20Hz frame.raw(ADC 0~4095)를 채널마다 그대로 보여 주고, 배선 점검에 필요한 표시를 붙인다.
 * 자세 판단이나 보정은 하지 않는다. 판단과 접촉 불량 처리는 posture-server가 한다(second.missing).
 */

const ADC_MAX = 4095;
/** 눌렸다고 보는 값. 서버의 접촉 불량 판정(ws-live.md second.missing)과 같은 기준 */
const PRESSED = 50;
/** 한 프레임 사이에 이만큼 넘게 바뀌면 "튐"으로 센다 */
const JUMP = 500;

interface ChannelStats {
  /** 최근 창(약 5초) 값. 오래된 것부터 */
  series: number[];
  std: number;
  jumps: number;
  saturated: number;
  /** 다른 채널 절반 이상이 눌렸는데 이 채널만 0인 프레임 수 */
  zeroDrops: number;
}

function channelStats(frames: readonly FrameMessage[], k: number): ChannelStats {
  const series = frames.map((f) => f.raw[k] ?? 0);
  const n = series.length;
  const mean = n ? series.reduce((s, v) => s + v, 0) / n : 0;
  const std = n ? Math.sqrt(series.reduce((s, v) => s + (v - mean) ** 2, 0) / n) : 0;
  let jumps = 0;
  for (let i = 1; i < n; i++) if (Math.abs(series[i] - series[i - 1]) > JUMP) jumps++;
  let zeroDrops = 0;
  for (const f of frames) {
    if ((f.raw[k] ?? 0) !== 0) continue;
    const others = f.raw.filter((v, j) => j !== k);
    if (others.filter((v) => v > PRESSED).length * 2 >= others.length) zeroDrops++;
  }
  return { series, std, jumps, saturated: series.filter((v) => v >= ADC_MAX).length, zeroDrops };
}

interface Extremes {
  /** 마지막으로 반영한 프레임 묶음 */
  frames: readonly FrameMessage[];
  /** 마지막으로 반영한 프레임 seq */
  seq: number;
  min: number[];
  max: number[];
}

const EMPTY_EXTREMES: Extremes = { frames: [], seq: -1, min: [], max: [] };

function addFrames(prev: Extremes, frames: readonly FrameMessage[]): Extremes {
  const last = frames.at(-1);
  // 서버를 다시 켜면 seq가 처음부터 다시 시작한다
  const since = last && last.seq < prev.seq ? -1 : prev.seq;
  const min = [...prev.min];
  const max = [...prev.max];
  let seq = since;
  for (const f of frames) {
    if (f.seq <= since) continue;
    f.raw.forEach((v, k) => {
      min[k] = Math.min(min[k] ?? v, v);
      max[k] = Math.max(max[k] ?? v, v);
    });
    seq = f.seq;
  }
  return { frames, seq: Math.max(seq, since), min, max };
}

export function SensorsPage() {
  const { source, connection, hello, status, lastSecond, url } = useLiveSeconds();
  const { frames, lastFrame } = useLiveFrames(100);
  const grid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;

  // 최솟값·최댓값은 초기화한 뒤로 받은 모든 프레임에서 잰다. 프레임 묶음이 바뀔 때 새 프레임(seq)만 더한다
  const [ext, setExt] = useState<Extremes>(EMPTY_EXTREMES);
  if (ext.frames !== frames) setExt(addFrames(ext, frames));
  const { min, max } = ext;
  const reset = () => setExt({ frames, seq: lastFrame?.seq ?? -1, min: [], max: [] });

  const stats = useMemo(() => {
    const out = new Map<number, ChannelStats>();
    for (const s of grid.sensors) if (s.channel !== null) out.set(s.channel, channelStats(frames, s.channel));
    return out;
  }, [frames, grid.sensors]);

  const missing = new Set(lastSecond?.missing ?? []);
  const raw = lastFrame?.raw ?? [];
  const pressedCount = raw.filter((v) => v > PRESSED).length;
  const saturatedNow = raw.filter((v) => v >= ADC_MAX).length;
  const suspect = [...stats.entries()].filter(([k, s]) => missing.has(k) || s.zeroDrops > 0 || s.jumps > 0).length;

  // 위쪽 줄: 지금 보고 있는 값이 실제 ESP32 값인지부터 알린다
  const live = source === "ws" && connection === "open";
  const origin =
    source === "mock"
      ? { tone: "warning", text: "브라우저 샘플 데이터 · 실제 센서 값이 아닙니다" }
      : !live
        ? { tone: "danger", text: `posture-server에 연결 중… (${url})` }
        : hello?.source === "serial"
          ? { tone: "success", text: `ESP32 연결됨 · ${status?.port ?? "포트 확인 중"}` }
          : hello?.source === "replay"
            ? { tone: "warning", text: "측정 파일 재생 중 · 실시간 센서 값이 아닙니다" }
            : { tone: "warning", text: "서버 샘플 착석자(--source mock) · 실제 센서 값이 아닙니다" };

  const rows = Array.from({ length: grid.rows }, (_, r) =>
    Array.from({ length: grid.cols }, (_, c) => grid.sensors.find((s) => s.row === r && s.col === c) ?? null),
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link href="/" className="flex w-fit items-center gap-1 text-[12px] text-muted hover:text-heading">
            <ArrowLeft className="size-3.5" aria-hidden />
            실시간으로 돌아가기
          </Link>
          <h1 className="text-[22px] font-bold text-heading">센서 원시값</h1>
          <p className="text-[13px] text-body">
            좌판 FSR 16개의 ADC 값(0~4095)을 20Hz로 그대로 봅니다. 보정된 무게가 아닙니다. 배치는 위에서 내려다본 좌판입니다.
          </p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="flex h-10 items-center gap-1.5 rounded-[10px] border border-card-border bg-surface px-3.5 text-[13px] font-medium text-body hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
        >
          <RotateCcw className="size-4" aria-hidden />
          최솟값·최댓값 초기화
        </button>
      </div>

      <section aria-label="연결 상태" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[14px] border border-card-border bg-surface px-4 py-3 text-[13px] text-body">
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: `var(--color-${origin.tone})` }} aria-hidden />
          <b className="font-medium text-heading">{origin.text}</b>
        </span>
        <Stat label="수신" value={status ? `${status.frameHz.toFixed(1)}Hz` : "—"} />
        <Stat label="마지막 프레임" value={status?.lastFrameAgoMs != null ? `${status.lastFrameAgoMs}ms 전` : "—"} />
        <Stat label="눌린 센서" value={`${pressedCount} / ${raw.length || grid.sensors.length}`} />
        <Stat label="포화(4095)" value={`${saturatedNow}개`} warn={saturatedNow > 0} />
        <Stat label="점검 필요" value={`${suspect}개`} warn={suspect > 0} />
        {source === "mock" ? (
          <button
            type="button"
            onClick={() => setSetting("dataSource", "ws")}
            className="ml-auto h-8 rounded-[8px] bg-primary px-3 text-[12px] font-medium text-white hover:bg-primary-hover"
          >
            서버에 연결
          </button>
        ) : null}
      </section>

      <div className="flex flex-col gap-2">
        <div className="text-center text-[12px] text-muted">앞 (무릎 쪽)</div>
        <div className="flex items-stretch gap-2">
          <Side>왼쪽</Side>
          <div className="grid min-w-0 flex-1 gap-3" style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }}>
            {rows.flat().map((s, i) =>
              s && s.channel !== null ? (
                <SensorCard
                  key={s.id}
                  sensor={s}
                  value={raw[s.channel] ?? null}
                  min={min[s.channel]}
                  max={max[s.channel]}
                  stats={stats.get(s.channel)}
                  missing={missing.has(s.channel)}
                />
              ) : (
                <div key={s?.id ?? i} className="rounded-[14px] border border-dashed border-card-border p-3 text-[12px] text-muted">
                  {s ? `${s.id} · 연결 안 됨` : "센서 없음"}
                </div>
              ),
            )}
          </div>
          <Side>오른쪽</Side>
        </div>
        <div className="text-center text-[12px] text-muted">뒤 (엉덩이 쪽)</div>
      </div>

      <section className="flex flex-col gap-2 rounded-[14px] border border-card-border bg-surface px-4 py-3 text-[12px] leading-5 text-body">
        <h2 className="text-[13px] font-semibold text-heading">점검하는 법</h2>
        <p>아무도 안 앉았을 때 모든 칸이 0 근처면 정상입니다. 센서를 하나씩 눌렀다 떼어서 그 칸만 오르고 다시 내려오는지 봅니다.</p>
        <ul className="list-disc pl-5">
          <li><b className="text-heading">포화</b>: 4095에 닿은 프레임 수(최근 5초). 계속 닿으면 분압 회로에 직렬 저항(4.7kΩ)을 넣는 것을 고려합니다.</li>
          <li><b className="text-heading">0 끊김</b>: 다른 센서 절반 이상이 눌렸는데 이 센서만 0이 된 프레임 수. 점퍼선·접촉 불량을 의심합니다.</li>
          <li><b className="text-heading">튐</b>: 한 프레임 사이에 {JUMP} 넘게 바뀐 횟수. <b className="text-heading">흔들림</b>은 최근 5초 표준편차입니다.</li>
          <li><b className="text-heading">접촉 불량</b>: 서버가 이번 1초를 접촉 불량으로 보고 값에서 뺀 채널입니다.</li>
        </ul>
      </section>
    </div>
  );
}

function Side({ children }: { children: string }) {
  return (
    <div className="hidden w-5 shrink-0 items-center justify-center text-[12px] text-muted [writing-mode:vertical-rl] sm:flex">{children}</div>
  );
}

function Stat({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-muted">{label}</span>
      <b className={`font-mono font-semibold ${warn ? "text-warning" : "text-heading"}`}>{value}</b>
    </span>
  );
}

function SensorCard({
  sensor,
  value,
  min,
  max,
  stats,
  missing,
}: {
  sensor: SensorPosition;
  value: number | null;
  min: number | undefined;
  max: number | undefined;
  stats: ChannelStats | undefined;
  missing: boolean;
}) {
  const v = value ?? 0;
  const norm = v / ADC_MAX;
  const flags = [
    missing ? { text: "접촉 불량", tone: "danger" } : null,
    stats && stats.saturated > 0 ? { text: `포화 ${stats.saturated}`, tone: "danger" } : null,
    stats && stats.zeroDrops > 0 ? { text: `0 끊김 ${stats.zeroDrops}`, tone: "warning" } : null,
    stats && stats.jumps > 0 ? { text: `튐 ${stats.jumps}`, tone: "warning" } : null,
  ].filter((f): f is { text: string; tone: string } => f !== null);
  return (
    <article
      aria-label={`C${sensor.channel} ${sensor.id}`}
      className="flex min-w-0 flex-col gap-2 rounded-[14px] border bg-surface p-3"
      style={{ borderColor: flags.some((f) => f.tone === "danger") ? "var(--color-danger)" : "var(--color-card-border)" }}
    >
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <b className="font-mono font-semibold text-heading">C{sensor.channel}</b>
        <span className="truncate text-muted">{sensor.id}</span>
      </div>
      <div className="font-mono text-[26px] font-bold leading-none tabular-nums" style={{ color: v > PRESSED ? heatColor(norm) : "var(--color-body)" }}>
        {value ?? "—"}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-track" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${norm * 100}%`, background: HEAT_GRADIENT_CSS, backgroundSize: `${norm > 0 ? 100 / norm : 100}% 100%` }} />
      </div>
      <Sparkline data={stats?.series ?? []} color={v > PRESSED ? heatColor(Math.max(norm, 0.3)) : "#5a6068"} height={36} domain={[0, ADC_MAX]} />
      <dl className="grid grid-cols-3 gap-1 text-[11px] text-muted">
        <div><dt>최소</dt><dd className="font-mono text-body">{min ?? "—"}</dd></div>
        <div><dt>최대</dt><dd className="font-mono text-body">{max ?? "—"}</dd></div>
        <div><dt>흔들림</dt><dd className="font-mono text-body">{stats ? `±${Math.round(stats.std)}` : "—"}</dd></div>
      </dl>
      {flags.length ? (
        <div className="flex flex-wrap gap-1">
          {flags.map((f) => (
            <span
              key={f.text}
              className="rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{ color: `var(--color-${f.tone})`, background: `var(--color-${f.tone}-soft)` }}
            >
              {f.text}
            </span>
          ))}
        </div>
      ) : null}
    </article>
  );
}
