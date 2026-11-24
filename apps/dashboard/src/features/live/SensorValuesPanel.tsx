"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DEFAULT_SENSOR_LAYOUT, useLiveFrames, useLiveSeconds } from "@/api/live";
import type { SeatedRule } from "@/api/live/types";
import { heatColor, heatTextColor } from "@/lib/heatColor";
import { setSetting } from "@/lib/settings";
import { sensorOrigin } from "@/features/sensors/origin";

const ADC_MAX = 4095;
/** 눌렸다고 보는 값(ws-live.md second.missing 판정과 같은 기준) */
const PRESSED = 50;

/**
 * 실시간 화면의 "센서 값" 카드: ESP32가 보낸 좌판 FSR 16개의 ADC 원시값(0~4095)을
 * 좌판 배치(4×4, 위가 앞)대로 숫자로 보인다. 칸 색은 값의 세기, 빨간 테두리는 4095 포화,
 * 주황 테두리는 서버가 이번 1초를 접촉 불량으로 본 채널이다. 자세한 점검은 /sensors에서 한다.
 */
export function SensorValuesPanel() {
  const seconds = useLiveSeconds();
  // 숫자를 읽을 수 있게 5Hz로만 다시 그린다
  const { lastFrame } = useLiveFrames(200);
  const grid = (seconds.hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;
  const origin = sensorOrigin(seconds);
  const raw = lastFrame?.raw ?? null;
  const missing = new Set(seconds.lastSecond?.missing ?? []);
  const cells = Array.from({ length: grid.rows * grid.cols }, (_, i) => {
    const r = Math.floor(i / grid.cols);
    const c = i % grid.cols;
    return grid.sensors.find((s) => s.row === r && s.col === c) ?? null;
  });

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

      <div className="flex flex-col gap-1">
        <span className="text-center text-[11px] text-muted">앞</span>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }}>
          {cells.map((s, i) => {
            if (!s || s.channel === null) {
              return <div key={s?.id ?? `empty-${i}`} className="h-[52px] rounded-[8px] border border-dashed border-card-border" />;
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
        <span className="text-center text-[11px] text-muted">뒤</span>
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

      <p className="text-[11px] leading-4 text-muted">
        ADC 원시값(0~4095), 보정된 무게가 아닙니다. 빨간 테두리는 4095 포화, 주황 테두리는 접촉 불량으로 본 채널입니다.
      </p>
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
      <p className="text-[11px] leading-4 text-muted">
        {rule?.minChannels
          ? `1초 프레임의 ${Math.round((rule.pressedShare ?? 0.25) * 100)}% 넘게 눌린 센서가 ${rule.minChannels}개 이상이고 그 부하 합이 기준을 넘는 1초가 ${rule.enterSeconds}초 이어지면 앉음, 아닌 1초가 ${rule.leaveSeconds}초 이어지면 자리 비움입니다. 한 프레임만 튀는 노이즈는 무시하고, 접촉이 깜빡여도 눌린 것으로 셉니다.`
          : "1초 동안의 채널별 중앙값(0~1)을 더한 값입니다. 센서를 0.5초 넘게 누르거나 실제로 앉아야 기준을 넘습니다."}
      </p>
    </div>
  );
}
