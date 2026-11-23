"use client";

import { useEffect, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import type { CalibrationMessage } from "@/api/live/types";
import { useApi, useQuery, type Calibration } from "@/api/rest";
import { GhostButton, NeedServer, PrimaryButton, Section } from "@/features/shell/Section";
import { PostureGuide } from "./PostureGuide";

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

type Progress = Pick<
  CalibrationMessage,
  "id" | "state" | "round" | "rounds" | "roundSeconds" | "collected" | "warning" | "baselineId" | "userId"
>;

/** `/calibration` 기준 자세(개인 Baseline) 측정. 상세설계서 3.3.1 표 4의 절차를 따른다 */
export function CalibrationPage() {
  const { api, switchToServer } = useApi();
  const { hello, calibration: live } = useLiveSeconds();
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

      {/* 기준의 숫자(f1, f2, 압력 중심)와 이전 기준 목록은 처음 보는 사람이 알기 어려워 이 화면에 두지 않는다 */}
      <div className="flex max-w-[760px] flex-col gap-5">
        <PostureGuide onStart={start} startLabel={active ? "다시 측정하기" : "측정 시작"} startDisabled={running} />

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
              {active
                ? `${fmtTime(active.createdAt)}에 잰 기준을 쓰고 있어요. 의자나 앉는 습관이 바뀌었으면 다시 재세요.`
                : "아직 기준이 없습니다. 기준이 생기기 전에는 자세 알림이 꺼져 있습니다."}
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
