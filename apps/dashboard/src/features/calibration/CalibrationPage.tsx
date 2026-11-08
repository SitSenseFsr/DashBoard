"use client";

import { useEffect, useState } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import type { CalibrationMessage, SensorGrid } from "@/api/live/types";
import { useApi, useQuery, type Baseline, type Calibration } from "@/api/rest";
import { HeatLegend, SeatHeatmap } from "@/components/charts";
import { GhostButton, NeedServer, PrimaryButton, Section } from "@/features/shell/Section";

/** Baseline의 센서별 평균(센서 id → 값)을 SeatHeatmap이 받는 채널 순서 배열로 바꾼다 */
export function baselineNorm(grid: SensorGrid, mean: Record<string, number>): number[] {
  const out: number[] = [];
  for (const s of grid.sensors) if (s.channel !== null) out[s.channel] = mean[s.id] ?? 0;
  return out;
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const signed = (x: number) => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + Math.abs(x).toFixed(2);

type Progress = Pick<
  CalibrationMessage,
  "id" | "state" | "round" | "rounds" | "roundSeconds" | "collected" | "warning" | "baselineId" | "userId"
>;

/** `/calibration` 기준 자세(개인 Baseline) 측정. 상세설계서 3.3.1 표 4의 절차를 따른다 */
export function CalibrationPage() {
  const { api, switchToServer } = useApi();
  const { hello, calibration: live } = useLiveSeconds();
  const grid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;
  const user = hello?.user ?? null;
  const [started, setStarted] = useState<Calibration | null>(null);
  const [error, setError] = useState<string | null>(null);
  const initial = useQuery((a) => a.currentCalibration().catch(() => null));
  const baselines = useQuery(user ? (a) => a.listBaselines(user.id) : null, [user?.id]);

  // 화면에 보일 진행 상황: WS로 온 최신 값 → 시작 응답 → 처음 불러온 값
  const candidates = [live, started, initial.data].filter(Boolean) as Progress[];
  const progress = candidates.sort((a, b) => b.id - a.id || rank(b) - rank(a))[0] ?? null;
  const running = progress !== null && progress.state !== "done" && progress.state !== "cancelled";

  useEffect(() => {
    if (progress?.state === "done") baselines.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress?.state, progress?.id]);

  if (!api) return <NeedServer onConnect={switchToServer} />;

  const start = async () => {
    setError(null);
    try {
      setStarted(await api.startCalibration());
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const cancel = async () => {
    if (!progress) return;
    try {
      setStarted(await api.cancelCalibration(progress.id));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const activate = async (b: Baseline) => {
    try {
      await api.activateBaseline(b.id);
      baselines.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const active = baselines.data?.find((b) => b.active) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[22px] font-bold text-heading">기준 자세 측정</h1>
        <p className="mt-1 text-[13px] text-body">
          {user ? <b className="text-heading">{user.name}</b> : "지금 앉은 사람"}님의 평소 바른 자세 압력을 재서 개인 기준(Baseline)으로
          저장합니다. 이후 자세 판단과 알림은 이 기준과 비교합니다.
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5">
          <Section title="이렇게 앉아 주세요" aside="상세설계서 3.3.1">
            <ol className="flex flex-col gap-2.5 text-[14px] text-body">
              <Step n={1}>엉덩이와 허벅지가 좌판에 안정적으로 닿도록 깊숙이 앉습니다.</Step>
              <Step n={2}>몸통을 좌우로 기울이지 않고 정면을 봅니다.</Step>
              <Step n={3}>등을 등받이에 편하게 기댑니다.</Step>
            </ol>
            <p className="text-[13px] text-muted">
              30초 동안 그대로 앉아 있고, 일어났다가 다시 앉기를 3번 합니다(총 약 2분). 도중에 일어나거나 많이 움직이면 그 회차만 다시 잽니다.
            </p>
          </Section>

          <Section title="측정" aside={progress ? `#${progress.id}` : undefined}>
            {running && progress ? (
              <RunningView p={progress} />
            ) : progress?.state === "done" ? (
              <p className="rounded-[12px] bg-success-soft px-4 py-3 text-[14px] text-heading">
                측정을 마쳤습니다. 새 기준이 바로 적용됐습니다.
              </p>
            ) : progress?.state === "cancelled" ? (
              <p className="text-[14px] text-body">측정을 취소했습니다.</p>
            ) : (
              <p className="text-[14px] text-body">
                {active ? "이미 기준이 있습니다. 의자나 앉는 습관이 바뀌었으면 다시 재세요." : "아직 기준이 없습니다. 기준이 생기기 전에는 자세 알림이 꺼져 있습니다."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {running ? (
                <GhostButton onClick={cancel}>측정 취소</GhostButton>
              ) : (
                <PrimaryButton onClick={start}>{active ? "다시 측정하기" : "측정 시작"}</PrimaryButton>
              )}
              {running && hello?.source === "mock" ? <MockHelpers state={progress!.state} /> : null}
            </div>
            {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          </Section>
        </div>

        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-5">
          <Section title="지금 쓰는 기준" aside={active ? fmtTime(active.createdAt) : "없음"}>
            {active ? (
              <>
                <SeatHeatmap grid={grid} norm={baselineNorm(grid, active.sensorMean)} mode="interp" cop={{ x: active.copXMean, y: active.copYMean }} />
                <HeatLegend />
                <dl className="grid grid-cols-3 gap-2 text-center">
                  <Stat label="좌우 균형 f1" value={signed(active.lrMean)} sub={`±${active.lrStd.toFixed(3)}`} />
                  <Stat label="앞뒤 균형 f2" value={signed(active.fbMean)} sub={`±${active.fbStd.toFixed(3)}`} />
                  <Stat label="압력 중심" value={`${signed(active.copXMean)}, ${signed(active.copYMean)}`} sub="x, y" />
                </dl>
              </>
            ) : (
              <p className="text-[13px] text-muted">측정을 마치면 평소 앉은 압력 분포가 여기에 나옵니다.</p>
            )}
          </Section>

          {baselines.data && baselines.data.length > 1 ? (
            <Section title="이전 기준">
              <ul className="flex flex-col gap-1.5">
                {baselines.data.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2 rounded-[10px] bg-page px-3 py-2 text-[13px]">
                    <span className="text-body">
                      #{b.id} · {fmtTime(b.createdAt)} · f1 {signed(b.lrMean)} · f2 {signed(b.fbMean)}
                    </span>
                    {b.active ? (
                      <span className="text-[12px] text-success">사용 중</span>
                    ) : (
                      <button type="button" onClick={() => activate(b)} className="text-[12px] text-primary hover:underline">
                        이 기준 쓰기
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function rank(p: Progress): number {
  return p.state === "done" || p.state === "cancelled" ? 2 : 1;
}

function RunningView({ p }: { p: Progress }) {
  const pct = Math.min(1, p.collected / p.roundSeconds);
  const msg =
    p.state === "waiting_seat"
      ? "기준 자세로 앉아 주세요"
      : p.state === "measuring"
        ? `그대로 계세요 · ${p.roundSeconds - p.collected}초 남음`
        : "잠깐 일어났다가 다시 앉아 주세요";
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex flex-wrap items-center gap-6" aria-live="polite">
      <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={`${p.round}회차 ${p.collected}/${p.roundSeconds}초`}>
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-track)" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={p.state === "measuring" ? "var(--color-primary)" : "var(--color-muted)"}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          transform="rotate(-90 60 60)"
          style={{ transition: "stroke-dasharray 0.8s linear" }}
        />
        <text x="60" y="58" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--color-heading)">
          {p.collected}
        </text>
        <text x="60" y="78" textAnchor="middle" fontSize="12" fill="var(--color-muted)">
          / {p.roundSeconds}초
        </text>
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex gap-1.5" aria-label={`${p.rounds}회 중 ${p.round}회차`}>
          {Array.from({ length: p.rounds }, (_, i) => (
            <span
              key={i}
              className="h-2 flex-1 rounded-full"
              style={{
                background: i + 1 < p.round ? "var(--color-success)" : i + 1 === p.round ? "var(--color-primary)" : "var(--color-track)",
              }}
            />
          ))}
        </div>
        <p className="text-[13px] text-muted">
          {p.round} / {p.rounds}회차
        </p>
        <p className="text-[18px] font-semibold text-heading">{msg}</p>
        {p.warning ? <p className="rounded-[10px] bg-warning-soft px-3 py-2 text-[13px] text-warning">{p.warning}</p> : null}
      </div>
    </div>
  );
}

/** posture-server를 --source mock으로 띄웠을 때만: 합성 착석자를 일으킨다 */
function MockHelpers({ state }: { state: CalibrationMessage["state"] }) {
  const { api } = useApi();
  if (!api) return null;
  return (
    <GhostButton onClick={() => void api.mockStand(4)} title="샘플 센서의 합성 착석자가 4초 동안 일어납니다">
      {state === "waiting_stand" ? "샘플: 일어났다 앉기" : "샘플: 잠깐 일어나기"}
    </GhostButton>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 flex-none items-center justify-center rounded-full bg-chip font-mono text-[12px] text-heading">{n}</span>
      <span>{children}</span>
    </li>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-[10px] bg-page px-2 py-2.5">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className="mt-0.5 font-mono text-[14px] font-semibold text-heading">{value}</dd>
      <dd className="text-[11px] text-muted">{sub}</dd>
    </div>
  );
}
