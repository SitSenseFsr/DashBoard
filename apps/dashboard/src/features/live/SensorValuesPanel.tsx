"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DEFAULT_SENSOR_LAYOUT, useLiveFrames, useLiveSeconds } from "@/api/live";
import type { SeatedRule, SensorGrid } from "@/api/live/types";
import { heatColor, heatTextColor } from "@/lib/heatColor";
import { setSetting } from "@/lib/settings";
import { sensorOrigin } from "@/features/sensors/origin";
import { mirrorCols, usesSerialSeatWiring } from "@/api/live/seatWiring";

const ADC_MAX = 4095;
/** 눌렸다고 보는 값(ws-live.md second.missing 판정과 같은 기준) */
const PRESSED = 50;

/**
 * 실시간 화면의 "센서 값" 카드: ESP32가 보낸 FSR의 ADC 원시값(0~4095)을 등판(2×2)과
 * 좌판 배치(4×4 또는 13개, 실제 방석이면 앉은 사람 시점: 위가 뒤, 왼쪽이 앉은 사람의 왼쪽)대로 숫자로 보인다. 칸 색은 값의 세기, 빨간 테두리는 4095 포화,
 * 주황 테두리는 서버가 이번 1초를 접촉 불량으로 본 채널이다. 자세한 점검은 /sensors에서 한다.
 */
export function SensorValuesPanel() {
  const seconds = useLiveSeconds();
  // 실제 센서는 5Hz로, 샘플 데모는 숫자가 눈 아프게 튀지 않도록 더 천천히 다시 그린다
  const isMock = seconds.source === "mock" || seconds.hello?.source === "mock";
  const { lastFrame } = useLiveFrames(isMock ? 700 : 200);
  const layout = seconds.hello?.layout ?? DEFAULT_SENSOR_LAYOUT;
  // 실제 방석 배치는 의자 정면에서 본 모습(seatWiring.ts)이라 좌우만 뒤집어 앉은 사람 시점으로 그린다: 위가 뒤, 왼쪽이 앉은 사람의 왼쪽
  const fromFront = usesSerialSeatWiring(seconds.hello);
  const grid = fromFront ? mirrorCols(layout.seat) : layout.seat;
  // 등판 배치는 이미 앉은 사람 시점이다(row 0 = 위, col 0 = 앉은 사람의 왼쪽)
  const back = layout.back;
  const origin = sensorOrigin(seconds);
  const raw = lastFrame?.raw ?? null;
  const missing = new Set(seconds.lastSecond?.missing ?? []);

  return (
    <section aria-label="센서 값" className="flex flex-col gap-3 rounded-[18px] border border-card-border bg-surface px-5 py-[18px]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">센서 값</h2>
        <Link href="/sensors" className="flex items-center gap-0.5 text-[12px] text-muted hover:text-heading">
          자세히
          <ChevronRight className="size-3.5" aria-hidden />
        </Link>
      </div>

      <div className="flex items-center gap-2 text-[12px]">
        <span className="size-2 shrink-0 rounded-full" style={{ background: `var(--color-${origin.tone})` }} aria-hidden />
        <span className={origin.real ? "text-body" : "text-warning"}>{origin.text}</span>
        {origin.real && seconds.status ? (
          <span className="ml-auto font-mono text-muted">{seconds.status.frameHz.toFixed(0)}Hz</span>
        ) : null}
      </div>

      {back.sensors.length ? (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-muted">등판 · 위가 어깨 쪽</span>
          {/* 좌판 칸과 같은 크기가 되게 폭을 좁혀 가운데에 둔다 */}
          <div className="mx-auto" style={{ width: `${Math.min(1, back.cols / grid.cols) * 100}%` }}>
            <SensorCells grid={back} raw={raw} missing={missing} />
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        {back.sensors.length ? <span className="text-[11px] text-muted">좌판</span> : null}
        <span className="text-center text-[11px] text-muted">{fromFront ? "뒤" : "앞"}</span>
        <SensorCells grid={grid} raw={raw} missing={missing} />
        <span className="text-center text-[11px] text-muted">{fromFront ? "앞" : "뒤"}</span>
      </div>

      {origin.real && seconds.lastSecond ? (
        <SeatedCheck
          seated={seconds.lastSecond.seated}
          // 새 서버는 판정에 쓴 근거를 보낸다. 옛 서버면 중앙값으로 어림한다
          load={seconds.lastSecond.presence?.load ?? seconds.lastSecond.total}
          channels={seconds.lastSecond.presence?.channels ?? seconds.lastSecond.median.filter((v) => v > PRESSED).length}
          rule={seconds.hello?.seated ?? null}
        />
      ) : null}

      {seconds.source === "mock" ? (
        <button
          type="button"
          onClick={() => setSetting("dataSource", "ws")}
          className="h-9 rounded-[10px] bg-primary text-[13px] font-medium text-white hover:bg-primary-hover"
        >
          서버에 연결해 ESP32 값 보기
        </button>
      ) : null}
    </section>
  );
}

/** 격자 하나(좌판 또는 등판)를 배치대로 그린다. 칸마다 채널 이름과 ADC 원시값 */
function SensorCells({ grid, raw, missing }: {
  grid: SensorGrid;
  raw: readonly number[] | null;
  missing: ReadonlySet<number>;
}) {
  const cells = Array.from({ length: grid.rows * grid.cols }, (_, i) => {
    const r = Math.floor(i / grid.cols);
    const c = i % grid.cols;
    return grid.sensors.find((s) => s.row === r && s.col === c) ?? null;
  });
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }}>
      {cells.map((s, i) => {
        // 센서가 없는 칸(13개 배치의 빈자리)은 비워 두고, 배선이 안 된 센서 자리만 점선으로 보인다
        if (!s) return <div key={`empty-${i}`} className="h-[52px]" aria-hidden />;
        if (s.channel === null) {
          return (
            <div
              key={s.id}
              title={`${s.id} · 채널 미정`}
              className="flex h-[52px] items-center justify-center rounded-[8px] border border-dashed border-card-border text-[10px] text-muted"
            >
              {s.id}
            </div>
          );
        }
        const v = raw?.[s.channel] ?? null;
        const pressed = v !== null && v > PRESSED;
        const norm = (v ?? 0) / ADC_MAX;
        const border =
          v !== null && v >= ADC_MAX ? "var(--color-danger)" : missing.has(s.channel) ? "var(--color-warning)" : "transparent";
        return (
          <div
            key={s.id}
            title={`C${s.channel} (${s.id}) · ${v ?? "값 없음"}`}
            className="flex h-[52px] flex-col items-center justify-center rounded-[8px] border-2 bg-track"
            style={{
              borderColor: border,
              background: pressed ? heatColor(norm) : undefined,
              color: pressed ? heatTextColor(norm) : "var(--color-body)",
            }}
          >
            <span className="text-[10px] leading-3 opacity-75">C{s.channel}</span>
            <b className="font-mono text-[15px] font-semibold leading-5 tabular-nums">{v ?? "—"}</b>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 서버가 이번 1초를 "앉음"으로 본 근거(second.presence): 눌린 센서 수와 그 부하 합이 기준 이상인가.
 * 센서 값이 보이는데 아바타가 없을 때(seated = false) 그 이유를 보여 준다.
 */
function SeatedCheck({ seated, load, channels, rule }: {
  seated: boolean;
  load: number;
  channels: number;
  rule: SeatedRule | null;
}) {
  const min = rule?.totalMin ?? null;
  const ratio = min ? Math.min(1, load / min) : seated ? 1 : 0;
  return (
    <div className="flex flex-col gap-1.5 rounded-[10px] border border-card-border px-3 py-2.5">
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-body">앉음 판정</span>
        <span className="font-mono">
          <b className={seated ? "font-semibold text-success" : "font-semibold text-warning"}>{seated ? "앉음" : "자리 비움"}</b>
          <span className="text-muted">
            {" "}· 부하 {load.toFixed(2)}{min !== null ? ` / ${min.toFixed(2)}` : ""}
            {rule?.minChannels ? ` · 눌린 센서 ${channels} / ${rule.minChannels}개` : ""}
          </span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-track" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${ratio * 100}%`, background: seated ? "var(--color-success)" : "var(--color-warning)" }} />
      </div>
    </div>
  );
}
