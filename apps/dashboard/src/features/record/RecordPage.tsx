"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useSettings } from "@/lib/settings";
import { NeedServer, Section } from "@/features/shell/Section";
import {
  POSTURES,
  download,
  recordTake,
  takeProblems,
  toCsv,
  toJsonl,
  type Phase,
  type PostureLabel,
  type Take,
} from "./recording";

const PREP_SECONDS = 3;
const MEASURE_SECONDS = 10;

/**
 * 데이터 수집 화면: 참가자 ID를 넣고 자세 버튼을 누르면 3초 뒤 10초를 녹화한다.
 * 다 재면 학습용 JSONL(posture-eval seat13)과 보기용 CSV로 내려받는다. 녹화는 이 화면에만 있다가 저장할 때 파일이 된다.
 */
export function RecordPage() {
  const [settings, updateSettings] = useSettings();
  const { source, connection, lastSecond, status } = useLiveSeconds();
  const [subject, setSubject] = useState("");
  const [takes, setTakes] = useState<Partial<Record<PostureLabel, Take>>>({});
  const [running, setRunning] = useState<{ label: PostureLabel; phase: Phase } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  // 저장하지 않은 녹화가 있으면 나가기 전에 묻는다
  useEffect(() => {
    if (saved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saved]);
  useEffect(() => () => abortRef.current?.abort(), []);

  if (source === "mock") return <NeedServer onConnect={() => updateSettings("dataSource", "ws")} />;

  const live = connection === "open";
  const count = POSTURES.filter((p) => takes[p.label]).length;

  const start = async (label: PostureLabel) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setRunning({ label, phase: { phase: "connecting" } });
    try {
      const take = await recordTake({
        url: settings.wsUrl,
        label,
        prep: PREP_SECONDS,
        seconds: MEASURE_SECONDS,
        onPhase: (phase) => setRunning({ label, phase }),
        signal: controller.signal,
      });
      setTakes((t) => ({ ...t, [label]: take }));
      setSaved(false);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(e instanceof Error ? e.message : String(e));
    } finally {
      abortRef.current = null;
      setRunning(null);
    }
  };

  const fileName = (ext: string) => {
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    return `seat13-${subject.trim() || "U"}-${stamp}.${ext}`;
  };
  const save = (kind: "jsonl" | "csv") => {
    if (kind === "jsonl") download(fileName("jsonl"), toJsonl(takes), "application/x-ndjson");
    else download(fileName("csv"), toCsv(takes), "text/csv");
    setSaved(true);
  };
  const reset = () => {
    if (!saved && !window.confirm("저장하지 않은 녹화를 지우고 새 참가자를 잴까요?")) return;
    setTakes({});
    setSubject("");
    setSaved(true);
  };

  return (
    <div className="flex flex-col gap-4">
      <Section title="데이터 수집" aside={`자세마다 ${PREP_SECONDS}초 준비 뒤 ${MEASURE_SECONDS}초 녹화`}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            참가자 ID
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="예: U12"
              className="h-10 w-32 rounded-[10px] border border-card-border bg-transparent px-3 text-[14px] text-heading"
            />
          </label>
          <div className="flex items-center gap-2 pb-2.5 text-[13px]">
            <span
              className="size-2 rounded-full"
              style={{ background: live && status?.serial === "connected" ? "var(--color-success)" : "var(--color-warning)" }}
              aria-hidden
            />
            <span className="text-body">
              {!live ? "서버 연결 중" : status?.serial !== "connected" ? "ESP32 연결 안 됨" : lastSecond?.seated ? "앉음" : "자리 비움"}
            </span>
            {live && lastSecond ? <span className="font-mono text-muted">좌판 합 {lastSecond.total.toFixed(2)}</span> : null}
          </div>
          <button type="button" onClick={reset} className="ml-auto h-10 rounded-[10px] border border-card-border px-4 text-[13px] text-body hover:text-heading">
            새 참가자
          </button>
        </div>
        <p className="text-[12px] text-muted">
          의자에 먼저 그 자세로 앉은 뒤 버튼을 누르세요. 바른 자세 처음 3초가 그 사람의 기준이 되므로 바른 자세부터 잽니다.
        </p>
      </Section>

      {running ? <Countdown name={POSTURES.find((p) => p.label === running.label)!.name} phase={running.phase} onStop={() => abortRef.current?.abort()} /> : null}
      {error ? <p className="rounded-[12px] border border-danger px-4 py-3 text-[13px] text-danger">{error}</p> : null}

      <div className="grid gap-2.5 sm:grid-cols-2">
        {POSTURES.map((p, i) => {
          const take = takes[p.label];
          const problems = take ? takeProblems(take, MEASURE_SECONDS) : [];
          return (
            <div key={p.label} className="flex items-center gap-3 rounded-[14px] border border-card-border bg-surface px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-heading">
                  {i + 1}. {p.name}
                </p>
                <p className="text-[12px] text-muted">{p.instruction}</p>
                {take ? (
                  <p className={`mt-1 text-[12px] ${problems.length ? "text-warning" : "text-success"}`}>
                    {problems.length ? problems.join(" ") : `완료 · 프레임 ${take.frames}개, ${take.seconds}초 모두 앉음`}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                disabled={Boolean(running) || !live}
                onClick={() => void start(p.label)}
                className={`h-10 shrink-0 rounded-[10px] px-4 text-[13px] font-medium disabled:opacity-40 ${
                  take ? "border border-card-border text-body hover:text-heading" : "bg-primary text-white hover:bg-primary-hover"
                }`}
              >
                {take ? "다시 측정" : "측정"}
              </button>
            </div>
          );
        })}
      </div>

      <Section title="저장" aside={`${count} / ${POSTURES.length}개 자세`}>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!count || !subject.trim()}
            onClick={() => save("jsonl")}
            className="h-10 rounded-[10px] bg-primary px-4 text-[13px] font-medium text-white hover:bg-primary-hover disabled:opacity-40"
          >
            JSONL 저장 (학습용)
          </button>
          <button
            type="button"
            disabled={!count || !subject.trim()}
            onClick={() => save("csv")}
            className="h-10 rounded-[10px] border border-card-border px-4 text-[13px] text-body hover:text-heading disabled:opacity-40"
          >
            CSV 저장 (값 보기용)
          </button>
        </div>
        <p className="text-[12px] text-muted">
          {subject.trim() ? `파일 이름: ${fileName("jsonl")}` : "참가자 ID를 넣어야 저장할 수 있습니다."} 내려받은 JSONL은
          ~/SitSense/recordings로 옮기면 posture-eval seat13 --rec로 학습에 씁니다.
        </p>
      </Section>
    </div>
  );
}

function Countdown({ name, phase, onStop }: { name: string; phase: Phase; onStop: () => void }) {
  const [big, text] =
    phase.phase === "connecting"
      ? ["…", "서버에 연결하는 중"]
      : phase.phase === "prep"
        ? [String(phase.left), `${name} 자세를 잡으세요`]
        : [String(phase.left), `${name} 측정 중 · 그대로 유지하세요`];
  const progress = phase.phase === "measure" ? 1 - phase.left / MEASURE_SECONDS : 0;
  return (
    <section
      aria-live="polite"
      className={`flex items-center gap-5 rounded-[18px] border px-5 py-4 ${phase.phase === "measure" ? "border-primary" : "border-warning"} bg-surface`}
    >
      <span className="w-14 text-center font-mono text-[40px] font-semibold text-heading">{big}</span>
      <div className="flex-1">
        <p className="text-[15px] font-semibold text-heading">{text}</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-chip">
          <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
      <button type="button" onClick={onStop} className="h-9 rounded-[10px] border border-card-border px-3 text-[13px] text-body hover:text-heading">
        멈추기
      </button>
    </section>
  );
}
