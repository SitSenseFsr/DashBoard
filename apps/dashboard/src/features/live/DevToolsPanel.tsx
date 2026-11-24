"use client";

import Link from "next/link";
import { Activity, ChevronDown, ChevronRight } from "lucide-react";
import { POSTURE_IDS, type PostureId } from "@/api/live/types";
import { POSTURE_COLORS, POSTURE_SHORT } from "@/lib/posture";
import { createStoredChoice } from "@/lib/storedChoice";
import { MockSitterControls } from "./BaselinePanels";
import { AVATAR_SOURCES, DESK_MODES, QUALITY_MODES, useAvatarSource, useDesk, useSceneQuality } from "./scene/quality";

export type ControlMode = "live" | "manual" | "pick";
export interface Sliders {
  lr: number;
  fb: number;
  slump: number;
  /** 다리 꼬기: −1 왼다리 위 ~ 1 오른다리 위 */
  cross: number;
}

const MODES: ReadonlyArray<{ value: ControlMode; label: string }> = [
  { value: "live", label: "실시간" },
  { value: "manual", label: "직접 조작" },
  { value: "pick", label: "자세 선택" },
];

const useDevToolsOpen = createStoredChoice<"open" | "closed">("sitsense.devTools", ["open", "closed"], "closed");

const signed = (x: number) => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + Math.abs(x).toFixed(2);

export interface DevToolsPanelProps {
  mode: ControlMode;
  onMode: (m: ControlMode) => void;
  sliders: Sliders;
  onSliders: (s: Sliders) => void;
  auto: boolean;
  onAuto: (on: boolean) => void;
  pickId: PostureId;
  onPick: (id: PostureId) => void;
  demo: boolean;
  onDemo: (on: boolean) => void;
}

/**
 * 시연·시험에만 쓰는 조작을 한곳에 모은 접이식 카드: 아바타 입력(실시간·직접 조작·자세 선택),
 * 샘플 착석자 조작(서버 mock 소스), 3D 화질. 기본은 접혀 있고, 펼친 상태는 브라우저에 저장한다.
 */
export function DevToolsPanel(p: DevToolsPanelProps) {
  const [openState, setOpenState] = useDevToolsOpen();
  const [quality, setQuality] = useSceneQuality();
  const [avatarSource, setAvatarSource] = useAvatarSource();
  const [desk, setDesk] = useDesk();
  const open = openState === "open";
  return (
    <section className="rounded-[18px] border border-dashed border-card-border bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="dev-tools-body"
        onClick={() => setOpenState(open ? "closed" : "open")}
        className="flex w-full items-center justify-between gap-2 rounded-[18px] px-5 py-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
      >
        <span className="text-[14px] font-semibold text-body">개발자 도구</span>
        <span className="flex items-center gap-2 text-[12px] text-muted">
          {/* 접혀 있어도 화면이 실제 센서 값이 아니라는 것은 알 수 있어야 한다 */}
          {p.mode === "live" ? "시연·시험용" : <b className="font-medium text-warning">{p.mode === "manual" ? "직접 조작 중" : "자세 선택 중"}</b>}
          <ChevronDown size={16} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>

      {open ? (
        <div id="dev-tools-body" className="flex flex-col gap-5 border-t border-card-border px-5 pb-[18px] pt-4">
          <Link
            href="/sensors"
            className="flex h-10 items-center justify-between rounded-[10px] border border-card-border px-3.5 text-[13px] font-medium text-body hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
          >
            <span className="flex items-center gap-2">
              <Activity className="size-4" aria-hidden />
              센서 원시값 보기
            </span>
            <ChevronRight className="size-4" aria-hidden />
          </Link>

          <div className="flex flex-col gap-3">
            <h3 className="text-[13px] font-semibold text-body">아바타 입력</h3>
            <Segmented label="아바타 입력" options={MODES} value={p.mode} onChange={p.onMode} />

            {p.mode === "live" ? (
              <>
                <Segmented label="실시간에서 아바타가 따르는 것" options={AVATAR_SOURCES} value={avatarSource} onChange={setAvatarSource} />
              </>
            ) : null}

            {p.mode === "manual" ? (
              <>
                <Slider id="sl-lr" label="좌우 무게 이동" value={p.sliders.lr} min={-1} max={1} ends={["왼쪽", "오른쪽"]}
                  onChange={(lr) => p.onSliders({ ...p.sliders, lr })} />
                <Slider id="sl-fb" label="앞뒤 무게 이동" value={p.sliders.fb} min={-1} max={1} ends={["뒤 (기대기)", "앞 (숙이기)"]}
                  onChange={(fb) => p.onSliders({ ...p.sliders, fb })} />
                <Slider id="sl-slump" label="등 말림" value={p.sliders.slump} min={0} max={1} ends={["없음", "구부정"]}
                  onChange={(slump) => p.onSliders({ ...p.sliders, slump })} />
                <Slider id="sl-cross" label="다리 꼬기" value={p.sliders.cross} min={-1} max={1} ends={["왼다리 위", "오른다리 위"]}
                  onChange={(cross) => p.onSliders({ ...p.sliders, cross })} />
                <GhostButton pressed={p.auto} onClick={() => p.onAuto(!p.auto)}>
                  {p.auto ? "자동 움직임 멈추기" : "자동 움직임 시작"}
                </GhostButton>
              </>
            ) : null}

            {p.mode === "pick" ? (
              <>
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
                      {POSTURE_SHORT[id]}
                    </button>
                  ))}
                </div>
                <GhostButton pressed={p.demo} onClick={() => p.onDemo(!p.demo)}>
                  {p.demo ? "데모 자동 재생 멈추기" : "데모 자동 재생"}
                </GhostButton>
              </>
            ) : null}
          </div>

          <MockSitterControls />

          <div className="flex flex-col gap-3">
            <h3 className="text-[13px] font-semibold text-body">3D 화질</h3>
            <Segmented label="3D 화질" options={QUALITY_MODES} value={quality} onChange={setQuality} />
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-[13px] font-semibold text-body">책상</h3>
            <Segmented label="책상" options={DESK_MODES} value={desk} onChange={setDesk} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid gap-1 rounded-[10px] border border-card-border bg-surface p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className="h-[38px] rounded-[7px] text-[13px] font-medium text-body hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:bg-chip aria-pressed:text-heading"
        >
          {o.label}
        </button>
      ))}
    </div>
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
