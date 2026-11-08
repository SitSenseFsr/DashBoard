"use client";

import { POSTURE_IDS, type PostureId } from "@/api/live/types";
import { POSTURE_COLORS } from "@/lib/posture";
import type { PostureWeights } from "@/lib/postureBlend";

export type ControlMode = "live" | "manual" | "pick";
export interface Sliders {
  lr: number;
  fb: number;
  slump: number;
}

const MODES: ReadonlyArray<{ value: ControlMode; label: string }> = [
  { value: "live", label: "실시간" },
  { value: "manual", label: "직접 조작" },
  { value: "pick", label: "자세 선택" },
];

const SHORT: Record<PostureId, string> = { P0: "기준", P1: "전방", P2: "후방", P3: "좌측", P4: "우측", P5: "구부정" };

const signed = (x: number) => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + Math.abs(x).toFixed(2);

export interface PostureControlPanelProps {
  mode: ControlMode;
  onMode: (m: ControlMode) => void;
  /** 타일에 보일 자세. null이면 "—" */
  shownId: PostureId | null;
  title: string;
  meta: React.ReactNode;
  similarity: PostureWeights | null;
  sliders: Sliders;
  onSliders: (s: Sliders) => void;
  auto: boolean;
  onAuto: (on: boolean) => void;
  pickId: PostureId;
  onPick: (id: PostureId) => void;
  demo: boolean;
  onDemo: (on: boolean) => void;
}

/** 현재 자세, 동작 방식(실시간·직접 조작·자세 선택), 패턴 유사도 */
export function PostureControlPanel(p: PostureControlPanelProps) {
  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface px-5 py-[18px]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">현재 자세 (추정)</h2>
        <span className="font-mono text-[12px] text-muted">
          {p.mode === "live" ? "실시간 센서" : p.mode === "manual" ? "가상 센서" : "자세 선택"}
        </span>
      </div>

      <div className="flex items-center gap-3.5">
        <div
          className="flex size-[52px] flex-none items-center justify-center rounded-[14px] font-mono text-[17px] font-semibold text-page"
          style={{ background: p.shownId ? POSTURE_COLORS[p.shownId] : "var(--color-posture-away)" }}
        >
          {p.shownId ?? "—"}
        </div>
        <div className="min-w-0">
          <div className="text-[26px] font-bold leading-8 text-heading">{p.title}</div>
          <div className="text-[13px] text-body">{p.meta}</div>
        </div>
      </div>

      <div role="group" aria-label="동작 방식" className="grid grid-cols-3 gap-1 rounded-[10px] border border-card-border bg-surface p-1">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            aria-pressed={p.mode === m.value}
            onClick={() => p.onMode(m.value)}
            className="h-[38px] rounded-[7px] text-[13px] font-medium text-body hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:bg-chip aria-pressed:text-heading"
          >
            {m.label}
          </button>
        ))}
      </div>

      {p.mode === "manual" ? (
        <div className="flex flex-col gap-3">
          <Slider id="sl-lr" label="좌우 무게 이동" value={p.sliders.lr} min={-1} max={1} ends={["왼쪽", "오른쪽"]}
            onChange={(lr) => p.onSliders({ ...p.sliders, lr })} />
          <Slider id="sl-fb" label="앞뒤 무게 이동" value={p.sliders.fb} min={-1} max={1} ends={["뒤 (기대기)", "앞 (숙이기)"]}
            onChange={(fb) => p.onSliders({ ...p.sliders, fb })} />
          <Slider id="sl-slump" label="등 말림" value={p.sliders.slump} min={0} max={1} ends={["없음", "구부정"]}
            onChange={(slump) => p.onSliders({ ...p.sliders, slump })} />
          <GhostButton pressed={p.auto} onClick={() => p.onAuto(!p.auto)}>
            {p.auto ? "자동 움직임 멈추기" : "자동 움직임 시작"}
          </GhostButton>
        </div>
      ) : null}

      {p.mode === "pick" ? (
        <div className="flex flex-col gap-3">
          <div role="group" aria-label="자세 선택" className="grid grid-cols-3 gap-1.5">
            {POSTURE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={p.pickId === id}
                onClick={() => p.onPick(id)}
                className="flex h-[42px] items-center justify-center gap-1.5 rounded-[10px] border border-card-border bg-[#121417] text-[13px] font-medium text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:border-[#5a6068] aria-pressed:bg-chip"
              >
                <i className="size-2 rounded-full" style={{ background: POSTURE_COLORS[id] }} />
                {SHORT[id]}
              </button>
            ))}
          </div>
          <GhostButton pressed={p.demo} onClick={() => p.onDemo(!p.demo)}>
            {p.demo ? "데모 자동 재생 멈추기" : "데모 자동 재생"}
          </GhostButton>
        </div>
      ) : null}

      {p.similarity ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">패턴 유사도 (참고)</span>
          {POSTURE_IDS.map((id) => {
            const v = p.similarity![id];
            return (
              <div key={id} className="grid grid-cols-[84px_minmax(0,1fr)_40px] items-center gap-2 text-[12px] text-body">
                <span>
                  <b className="font-mono font-medium text-heading">{id}</b> {SHORT[id]}
                </span>
                <div className="h-1.5 overflow-hidden rounded-full bg-track">
                  <span className="block h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.round(v * 100)}%`, background: POSTURE_COLORS[id] }} />
                </div>
                <b className="text-right font-mono font-medium text-heading">{Math.round(v * 100)}%</b>
              </div>
            );
          })}
        </div>
      ) : null}

      <p className="text-[12px] leading-5 text-muted">
        {p.mode === "pick"
          ? "고른 자세의 예시 압력값으로 화면을 그립니다. 실제 센서 값이 아닙니다."
          : "아바타는 기준 자세 대비 압력 변화를 자세별 변화 패턴으로 나눈 비율만큼 섞여 움직입니다. 유사도는 자세별 예시 압력과의 거리이고, 자세 분류 모델의 확률이 아닙니다."}
        {p.mode === "manual" ? " 슬라이더가 만든 가상 센서값 16개로 그립니다." : ""}
      </p>
    </section>
  );
}

function Slider({ id, label, value, min, max, ends, onChange }: {
  id: string; label: string; value: number; min: number; max: number; ends: [string, string]; onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex justify-between text-[13px] text-body">
        <span>{label}</span>
        <b className="font-mono font-semibold text-heading">{min < 0 ? signed(value) : value.toFixed(2)}</b>
      </label>
      <input id={id} type="range" min={min} max={max} step={0.01} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="m-0 h-[22px] w-full accent-[#d9dde2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading" />
      <div className="flex justify-between text-[11px] text-muted">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  );
}

function GhostButton({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}
      className="h-10 rounded-[10px] border border-card-border text-[13px] font-medium text-body hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:bg-chip aria-pressed:text-heading">
      {children}
    </button>
  );
}
