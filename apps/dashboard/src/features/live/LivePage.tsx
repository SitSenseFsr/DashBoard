"use client";

import { useEffect, useMemo, useState } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { POSTURE_IDS, POSTURE_LABELS, type PostureId, type SensorGrid } from "@/api/live/types";
import { toMatrix } from "@/components/charts";
import { formatClock, POSTURE_COLORS } from "@/lib/posture";
import { decompose, pressureStats, similarity, synthesize, TEMPLATES, topPosture } from "@/lib/postureBlend";
import { ConnectionNotice } from "./ConnectionNotice";
import { LiveHeader } from "./LiveHeader";
import { PostureControlPanel, type ControlMode, type Sliders } from "./PostureControlPanel";
import { type AvatarDrive, SeatScene } from "./scene/SeatScene";
import { AlertPanel, BalancePanel, PressureMapPanel } from "./SidePanels";
import { TimelineCard } from "./TimelineCard";

/** 직접 조작의 자동 움직임: 여러 자세를 천천히 오가는 가상 착석 시나리오 [lr, fb, slump] */
const AUTO_KEYS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0], [0, 0.85, 0], [0, 0.3, 0], [-0.85, 0.1, 0], [0, 0, 0],
  [0.85, 0, 0], [0.2, -0.8, 0], [0, -0.2, 0.2], [0, 0.25, 0.9], [0, 0, 0],
];
const AUTO_MOVE_MS = 2600;
const AUTO_HOLD_MS = 1400;
const DEMO_STEP_MS = 3200;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** 행 우선 16개 값을 layout의 채널 순서로 바꾼다(SeatHeatmap은 채널 순서를 받는다) */
function toChannelOrder(grid: SensorGrid, values: readonly number[]): number[] {
  const out: number[] = [];
  for (const s of grid.sensors) if (s.channel !== null) out[s.channel] = values[s.row * grid.cols + s.col] ?? 0;
  return out;
}

/** `/` 실시간 화면(요구사항 명세서 기능 10). 왼쪽 3D 착석 뷰, 오른쪽 지표, 아래 자세 기록 */
export function LivePage() {
  const { hello, lastSecond, session } = useLiveSeconds();
  const grid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;

  const [mode, setMode] = useState<ControlMode>("live");
  const [sliders, setSliders] = useState<Sliders>({ lr: 0, fb: 0, slump: 0 });
  const [auto, setAuto] = useState(false);
  const [pickId, setPickId] = useState<PostureId>("P0");
  const [demo, setDemo] = useState(false);

  // 직접 조작: 자동 움직임
  useEffect(() => {
    if (mode !== "manual" || !auto) return;
    let raf = 0;
    let k = 0;
    let t0 = performance.now();
    let from: readonly [number, number, number] = AUTO_KEYS[0];
    let lastSet = 0;
    const step = (now: number) => {
      const el = now - t0;
      const to = AUTO_KEYS[(k + 1) % AUTO_KEYS.length];
      const e = ease(Math.min(1, el / AUTO_MOVE_MS));
      if (now - lastSet > 50) {
        lastSet = now;
        setSliders({ lr: from[0] + (to[0] - from[0]) * e, fb: from[1] + (to[1] - from[1]) * e, slump: from[2] + (to[2] - from[2]) * e });
      }
      if (el > AUTO_MOVE_MS + AUTO_HOLD_MS) {
        k = (k + 1) % AUTO_KEYS.length;
        from = to;
        t0 = now;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [mode, auto]);

  // 자세 선택: 데모 자동 재생
  useEffect(() => {
    if (mode !== "pick" || !demo) return;
    const id = setInterval(() => setPickId((cur) => POSTURE_IDS[(POSTURE_IDS.indexOf(cur) + 1) % POSTURE_IDS.length]), DEMO_STEP_MS);
    return () => clearInterval(id);
  }, [mode, demo]);

  // 화면에 그릴 값: 모드에 따라 실시간 센서, 가상 센서, 자세 예시값 중 하나
  const view = useMemo(() => {
    if (mode === "live") {
      const matrix = toMatrix(grid, lastSecond?.norm ?? null);
      const values = matrix.flat();
      const seated = lastSecond?.seated ?? false;
      return {
        matrix,
        values,
        seated,
        cop: lastSecond?.cop ?? null,
        balance: lastSecond?.balance ?? null,
        norm: lastSecond?.norm ?? null,
        serverPosture: seated ? (lastSecond?.posture?.id ?? null) : null,
      };
    }
    const values = mode === "manual" ? synthesize(sliders.lr, sliders.fb, sliders.slump) : [...TEMPLATES[pickId]];
    const matrix = Array.from({ length: grid.rows }, (_, r) => values.slice(r * grid.cols, r * grid.cols + grid.cols));
    const stats = pressureStats(values, grid.rows, grid.cols);
    return { matrix, values, seated: true, cop: stats.cop, balance: stats.balance, norm: toChannelOrder(grid, values), serverPosture: null };
  }, [mode, grid, lastSecond, sliders, pickId]);

  const sim = useMemo(() => (view.seated ? similarity(view.values) : null), [view]);
  const drive = useMemo<AvatarDrive>(
    () => (mode === "pick" ? { kind: "pose", id: pickId } : view.seated ? { kind: "blend", weights: decompose(view.values) } : { kind: "pose", id: "P0" }),
    [mode, pickId, view],
  );

  // 보여 줄 자세: 서버가 판단한 자세 → 없으면 가장 가까운 패턴(실시간·직접 조작) → 고른 자세
  const shownId: PostureId | null = !view.seated
    ? null
    : mode === "pick"
      ? pickId
      : (view.serverPosture ?? (sim ? topPosture(sim) : null));
  const fromServer = mode === "live" && view.serverPosture !== null;
  const title = !lastSecond && mode === "live" ? "대기 중" : !view.seated ? "자리 비움" : shownId ? POSTURE_LABELS[shownId] : "분류 전";
  const durMs = lastSecond && session.stateSinceT !== null ? lastSecond.t - session.stateSinceT : 0;
  const meta =
    mode === "live" ? (
      <>
        지속 <b className="font-mono font-medium text-heading">{formatClock(durMs)}</b>
        {view.seated ? (fromServer ? " · 서버 판단" : " · 가까운 패턴") : null}
      </>
    ) : mode === "manual" ? (
      <>
        가장 가까운 패턴 <b className="font-mono font-medium text-heading">{sim && shownId ? `${Math.round(sim[shownId] * 100)}%` : "—"}</b>
      </>
    ) : (
      <>데모 · 예시 압력값</>
    );

  const status = {
    caption: mode === "live" ? (fromServer ? "추정 자세" : "가까운 패턴") : mode === "manual" ? "가상 센서" : "자세 선택",
    code: shownId ?? "—",
    name: !view.seated ? "자리 비움" : shownId ? POSTURE_LABELS[shownId] : "분류 전",
    color: shownId ? POSTURE_COLORS[shownId] : "var(--color-muted)",
  };

  return (
    <div className="flex flex-col gap-5">
      <LiveHeader />
      <ConnectionNotice />
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_640px] lg:sticky lg:top-4">
          <div className="h-[70vh] min-h-[480px] lg:h-[min(80vh,760px)]">
            <SeatScene matrix={view.matrix} cop={view.cop} drive={drive} seated={view.seated} status={status} />
          </div>
        </div>
        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          <PostureControlPanel
            mode={mode}
            onMode={(m) => {
              setMode(m);
              if (m === "manual") setAuto(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
              if (m !== "pick") setDemo(false);
            }}
            shownId={shownId}
            title={title}
            meta={meta}
            similarity={sim}
            sliders={sliders}
            onSliders={(s) => {
              setAuto(false);
              setSliders(s);
            }}
            auto={auto}
            onAuto={setAuto}
            pickId={pickId}
            onPick={(id) => {
              setDemo(false);
              setPickId(id);
            }}
            demo={demo}
            onDemo={setDemo}
          />
          <AlertPanel />
          <BalancePanel balance={view.balance} />
          <PressureMapPanel grid={grid} norm={view.norm} cop={view.cop} />
        </aside>
      </div>
      <TimelineCard />
    </div>
  );
}
