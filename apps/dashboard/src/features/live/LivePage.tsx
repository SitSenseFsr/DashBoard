"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { DEFAULT_SENSOR_LAYOUT, useLiveSeconds } from "@/api/live";
import { rotateSeat180, usesSerialSeatWiring } from "@/api/live/seatWiring";
import { POSTURE_IDS, POSTURE_LABELS, type PostureId, type SensorGrid } from "@/api/live/types";
import { toMatrix } from "@/components/charts";
import { formatClock, POSTURE_COLORS } from "@/lib/posture";
import { gridCells } from "@/lib/barnes";
import { decompose, pressureStats, similarity, synthesize, templatesFor, topPosture } from "@/lib/postureBlend";
import { useApi, useQuery } from "@/api/rest";
import { ActiveProfileBadge, BaselineNotice } from "./BaselinePanels";
import { BodyRiskPanel, createRiskTracker, diffRisk, prependRiskLog, type RiskLogEntry } from "./BodyRiskPanel";
import { ConnectionNotice } from "./ConnectionNotice";
import { SensorValuesPanel } from "./SensorValuesPanel";
import { DevToolsPanel, type ControlMode, type Sliders } from "./DevToolsPanel";
import { type AvatarMotion, shownCross, useAvatarWeights } from "./avatarSignal";
import { useFrameNorm } from "./frameView";
import { legCrossWords, POSTURE_WORDS } from "@/lib/postureWords";
import { ModelPicker, modelLabel } from "./ModelPicker";
import { PosturePanel } from "./PosturePanel";
import { useReplayScore } from "./replayScore";
import { followsPosture, useAvatarSource } from "./scene/quality";
import { type AvatarDrive, type BackPads, type RiskSnapshot, SeatScene } from "./scene/SeatScene";
import { BalancePanel, PressureMapPanel } from "./SidePanels";
import { type ReplayControls, type ReplayState, TimelineCard } from "./TimelineCard";
import { entryAt, useRecentTimeline } from "./timelineStore";

/** 직접 조작의 자동 움직임: 여러 자세를 천천히 오가는 가상 착석 시나리오 [lr, fb, slump] */
const AUTO_KEYS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0], [0, 0.85, 0], [0, 0.3, 0], [-0.85, 0.1, 0], [0, 0, 0],
  [0.85, 0, 0], [0.2, -0.8, 0], [0, -0.2, 0.2], [0, 0.25, 0.9], [0, 0, 0],
];
const AUTO_MOVE_MS = 2600;
const AUTO_HOLD_MS = 1400;
const DEMO_STEP_MS = 3200;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** 행 우선 rows×cols 값을 layout의 채널 순서로 바꾼다(SeatHeatmap은 채널 순서를 받는다) */
function toChannelOrder(grid: SensorGrid, values: readonly number[]): number[] {
  const out: number[] = [];
  for (const s of grid.sensors) if (s.channel !== null) out[s.channel] = values[s.row * grid.cols + s.col] ?? 0;
  return out;
}

/** Baseline의 센서별 평균을 행 우선 rows×cols 값으로 바꾼다(아바타 혼합의 기준값). 센서가 없는 칸은 0 */
function baselineRowMajor(grid: SensorGrid, mean: Record<string, number>): number[] {
  const out = new Array<number>(grid.rows * grid.cols).fill(0);
  for (const s of grid.sensors) out[s.row * grid.cols + s.col] = mean[s.id] ?? 0;
  return out;
}

/** 등판 격자와 채널 순서 값(0~1)으로 3D 등받이에 붙일 패드를 만든다. 등판 센서가 없는 배치면 null */
function backPads(back: SensorGrid, norm: readonly number[] | null): BackPads | null {
  if (!back.sensors.length) return null;
  return {
    rows: back.rows,
    cols: back.cols,
    pads: back.sensors.map((s) => ({ row: s.row, col: s.col, value: s.channel === null ? null : (norm?.[s.channel] ?? 0) })),
  };
}

/** 실시간 모드에서 frame이 있으면 3D 뷰의 좌판 지도·압력 중심·아바타를 20Hz frame으로 그린다(#36). 판단은 그대로 second다 */
function LiveSeatScene({
  frames,
  grid,
  backGrid,
  backNorm,
  lastSecondT,
  motion,
  ...props
}: Omit<ComponentProps<typeof SeatScene>, "back"> & {
  frames: boolean;
  grid: SensorGrid;
  /** 등판 격자와, frame이 없을 때 쓸 채널 순서 값(1초 집계 또는 리플레이) */
  backGrid: SensorGrid;
  backNorm: readonly number[] | null;
  lastSecondT: number | null;
  /** 아바타는 앉은 직후의 압력을 기준으로 한 변화량을 키워서 움직인다(포화된 방석, avatarSignal.ts). 지금 자세 카드도 같은 값을 쓴다 */
  motion: AvatarMotion | null;
}) {
  const norm = useFrameNorm(frames, lastSecondT);
  const fromFrames = useMemo(() => {
    if (!norm) return null;
    const matrix = toMatrix(grid, norm);
    return { matrix, cop: props.seated ? pressureStats(matrix.flat(), grid.rows, grid.cols).cop : null };
  }, [norm, grid, props.seated]);
  const back = useMemo(() => backPads(backGrid, norm ?? backNorm), [backGrid, norm, backNorm]);
  const drive = useMemo<AvatarDrive>(
    () => (motion && props.drive.kind === "blend" ? { kind: "blend", weights: motion.weights } : props.drive),
    [motion, props.drive],
  );
  // 다리 꼬기는 압력으로 움직일 때(blend)만 보인다
  const legCross = drive.kind !== "blend" ? 0 : motion ? motion.cross : (props.legCross ?? 0);
  return (
    <SeatScene
      {...props}
      matrix={fromFrames?.matrix ?? props.matrix}
      back={back}
      cop={fromFrames ? fromFrames.cop : props.cop}
      drive={drive}
      legCross={legCross}
    />
  );
}

/** 오른쪽 압력 분포도 3D 뷰와 같은 frame 값으로 그린다 */
function LivePressureMap({
  frames,
  grid,
  back,
  lastSecondT,
  seated,
  norm,
  cop,
  fromFront,
}: {
  frames: boolean;
  grid: SensorGrid;
  back: SensorGrid;
  lastSecondT: number | null;
  seated: boolean;
  norm: readonly number[] | null;
  cop: ComponentProps<typeof PressureMapPanel>["cop"];
  fromFront: boolean;
}) {
  const frameNorm = useFrameNorm(frames, lastSecondT);
  const frameCop = useMemo(
    () => (frameNorm && seated ? pressureStats(toMatrix(grid, frameNorm).flat(), grid.rows, grid.cols).cop : null),
    [frameNorm, seated, grid],
  );
  return frameNorm ? (
    <PressureMapPanel grid={grid} back={back} norm={frameNorm} cop={frameCop} fromFront={fromFront} />
  ) : (
    <PressureMapPanel grid={grid} back={back} norm={norm} cop={cop} fromFront={fromFront} />
  );
}

/** `/` 실시간 화면(요구사항 명세서 기능 10). 왼쪽 3D 착석 뷰, 오른쪽 지표, 아래 자세 기록 */
export function LivePage() {
  const { hello, lastSecond, session } = useLiveSeconds();
  const rewired = usesSerialSeatWiring(hello);
  // 실제 방석의 배선 배치는 의자 정면에서 본 모습이다. 아바타·무게중심·균형·3D 좌판은 앉은 사람 기준
  // (row 0 = 앞, col 0 = 왼쪽)이어야 하므로 180도 돌린 격자를 쓰고, 압력 분포는 다시 정면 모습으로 그린다
  const shownGrid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).seat;
  // 등판은 좌판과 달리 배선 배치를 돌리지 않는다: 서버 배치가 이미 앉은 사람 기준(row 0 = 위, col 0 = 왼쪽)이다
  const backGrid = (hello?.layout ?? DEFAULT_SENSOR_LAYOUT).back;
  const grid = useMemo(() => (rewired ? rotateSeat180(shownGrid) : shownGrid), [rewired, shownGrid]);
  // 센서가 있는 칸과, 그 위치에 맞춘 자세별 예시값(4×4 전체면 원래 예시값 그대로)
  const cells = useMemo(() => gridCells(grid), [grid]);
  const templates = useMemo(() => templatesFor(grid.rows, grid.cols, cells), [grid.rows, grid.cols, cells]);
  const { api } = useApi();
  const userId = hello?.user?.id;
  const baselineId = hello?.baseline?.id;
  const baseline = useQuery(
    api && userId !== undefined && baselineId !== undefined ? (a) => a.activeBaseline(userId) : null,
    [userId, baselineId],
  );
  // 개인 Baseline이 있으면 아바타도 그 사람의 기준 자세 대비 변화량으로 섞는다
  const blendBase = useMemo(
    () => (baselineId !== undefined && baseline.data ? baselineRowMajor(grid, baseline.data.sensorMean) : undefined),
    [baseline.data, baselineId, grid],
  );

  const [mode, setMode] = useState<ControlMode>("live");
  const [avatarSource] = useAvatarSource();
  const avatarFollowsPosture = followsPosture(avatarSource);
  const replayScore = useReplayScore(lastSecond);
  const [sliders, setSliders] = useState<Sliders>({ lr: 0, fb: 0, slump: 0, cross: 0 });
  const [auto, setAuto] = useState(false);
  const [pickId, setPickId] = useState<PostureId>("P0");
  const [demo, setDemo] = useState(false);
  const entries = useRecentTimeline(lastSecond);
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const [riskSnap, setRiskSnap] = useState<RiskSnapshot | null>(null);
  const [riskLog, setRiskLog] = useState<readonly RiskLogEntry[]>([]);
  const riskPrev = useRef(createRiskTracker());
  const postureNameRef = useRef("");
  // 부위 부담이 단계(낮음/주의/높음)를 넘나들거나 뼈가 사라질 때만 로그에 남긴다. 아바타 옆 라벨 대신 쓴다
  const onRisk = useCallback((s: RiskSnapshot | null) => {
    setRiskSnap(s);
    if (!s) {
      riskPrev.current = createRiskTracker();
      return;
    }
    const added = diffRisk(riskPrev.current, s, postureNameRef.current, Date.now());
    if (added.length) setRiskLog((log) => prependRiskLog(log, added));
  }, []);
  const endRef = useRef(0);
  const startRef = useRef(0);
  useEffect(() => {
    endRef.current = entries.length ? entries[entries.length - 1].t : 0;
    startRef.current = entries.length ? entries[0].t : 0;
  }, [entries]);

  // 리플레이: 재생 중이면 기록 시각을 speed배로 앞으로 옮긴다. 끝에 닿으면 멈춘다
  const playing = replay?.playing ?? false;
  const speed = replay?.speed ?? 60;
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const step = (now: number) => {
      acc += (now - last) * speed;
      last = now;
      if (acc >= 33 * speed) {
        const adv = acc;
        acc = 0;
        setReplay((r) => {
          if (!r) return r;
          const t = Math.min(endRef.current, r.t + adv);
          return { ...r, t, playing: t < endRef.current };
        });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  const replayControls: ReplayControls = {
    onStart: () => {
      setMode("live");
      setAuto(false);
      setDemo(false);
      setReplay({ playing: true, speed: 60, t: startRef.current });
    },
    onToggle: () =>
      setReplay((r) =>
        r ? (r.playing ? { ...r, playing: false } : { ...r, playing: true, t: r.t >= endRef.current ? startRef.current : r.t }) : r,
      ),
    onSpeed: (sp) => setReplay((r) => (r ? { ...r, speed: sp } : r)),
    onSeek: (t) => {
      setMode("live");
      setReplay((r) => (r ? { ...r, t } : { playing: false, speed: 60, t }));
    },
    onExit: () => setReplay(null),
  };
  const replayEntry = replay ? entryAt(entries, replay.t) : null;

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
        setSliders((s) => ({ ...s, lr: from[0] + (to[0] - from[0]) * e, fb: from[1] + (to[1] - from[1]) * e, slump: from[2] + (to[2] - from[2]) * e }));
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
    if (replayEntry) {
      const matrix = toMatrix(grid, replayEntry.norm);
      return {
        matrix,
        values: matrix.flat(),
        seated: replayEntry.seated,
        cop: replayEntry.cop,
        balance: replayEntry.balance,
        norm: replayEntry.norm,
        serverPosture: replayEntry.posture,
      };
    }
    if (mode === "live") {
      const matrix = toMatrix(grid, lastSecond?.norm ?? null);
      const values = matrix.flat();
      const seated = lastSecond?.seated ?? false;
      // 실제 방석 배선으로 다시 놓은 화면이면 서버 배치로 계산한 cop·balance 대신 화면 격자에서 다시 구한다
      const local = rewired && lastSecond ? pressureStats(values, grid.rows, grid.cols) : null;
      return {
        matrix,
        values,
        seated,
        cop: local ? (seated ? local.cop : null) : (lastSecond?.cop ?? null),
        balance: local ? local.balance : (lastSecond?.balance ?? null),
        norm: lastSecond?.norm ?? null,
        serverPosture: seated ? (lastSecond?.posture?.id ?? null) : null,
      };
    }
    const values = mode === "manual" ? synthesize(sliders.lr, sliders.fb, sliders.slump, templates) : [...templates[pickId]];
    const matrix = Array.from({ length: grid.rows }, (_, r) => values.slice(r * grid.cols, r * grid.cols + grid.cols));
    const stats = pressureStats(values, grid.rows, grid.cols);
    return { matrix, values, seated: true, cop: stats.cop, balance: stats.balance, norm: toChannelOrder(grid, values), serverPosture: null };
  }, [mode, grid, lastSecond, sliders, pickId, replayEntry, rewired, templates]);

  const sim = useMemo(() => (view.seated ? similarity(view.values, templates) : null), [view, templates]);
  // 실시간 모드(리플레이 아님)에서만 좌판 지도와 아바타를 20Hz frame으로 그린다
  const frameDisplay = mode === "live" && !replayEntry;
  const liveNow = frameDisplay;
  // 아바타 움직임. 3D 뷰와 지금 자세 카드가 같은 값을 쓴다
  const motion = useAvatarWeights(frameDisplay, lastSecond?.t ?? null, grid, view.seated, backGrid);
  // 실시간에서 아바타가 압력을 따르면 지금 자세 카드도 아바타가 보이는 자세를 그대로 보인다.
  // 서버 판단(최근 5초 다수결, 1초 단위)은 몇 초 늦고 기준 자세가 배치와 맞지 않으면 틀어져 아바타와 어긋났다
  const followAvatar = liveNow && !avatarFollowsPosture && view.seated && motion !== null;
  const drive = useMemo<AvatarDrive>(
    () =>
      mode === "pick"
        ? { kind: "pose", id: pickId }
        : !view.seated
          ? { kind: "pose", id: "P0" }
          : mode === "live" && avatarFollowsPosture && view.serverPosture
            ? // 서버가 확정한 자세대로 움직인다(개발자 도구에서 고른다). 판단이 없으면 아래 압력 패턴으로 돌아간다
              { kind: "pose", id: view.serverPosture }
            : { kind: "blend", weights: decompose(view.values, mode === "live" && blendBase ? blendBase : undefined, templates) },
    [mode, pickId, view, blendBase, avatarFollowsPosture, templates],
  );

  // 보여 줄 자세: 서버가 판단한 자세 → 없으면 가장 가까운 패턴(실시간·직접 조작) → 고른 자세
  const shownId: PostureId | null = !view.seated
    ? null
    : mode === "pick"
      ? pickId
      : followAvatar
        ? motion.posture
        : (view.serverPosture ?? (sim ? topPosture(sim) : null));
  const fromServer = mode === "live" && !followAvatar && view.serverPosture !== null;
  // 아바타가 다리를 꼬고 있으면 카드에도 보인다(직접 조작은 슬라이더 값)
  // 서버(학습 모델)가 다리 꼬기로 확정했으면 그쪽을 따른다
  const serverCross = fromServer ? (lastSecond?.posture?.legCross ?? 0) : 0;
  const crossSide = !view.seated ? 0 : followAvatar ? motion.crossSide : mode === "manual" ? shownCross(sliders.cross, 0) : serverCross;
  // 학습 모델이 이번 1초에 가장 높게 본 자세의 확률. 규칙이거나 리플레이 중이면 없다
  const liveProba = mode === "live" && !replayEntry ? (lastSecond?.inference?.proba ?? null) : null;
  const confidence = liveProba ? Math.max(0, ...Object.values(liveProba)) : null;
  const title = !lastSecond && mode === "live" ? "대기 중" : !view.seated ? "자리 비움" : shownId ? POSTURE_LABELS[shownId] : "분류 전";
  const durMs = followAvatar
    ? motion.t - motion.since
    : lastSecond && session.stateSinceT !== null
      ? lastSecond.t - session.stateSinceT
      : 0;
  const meta = replayEntry ? (
    <>
      리플레이 <b className="font-mono font-medium text-heading">{new Date(replayEntry.t).toLocaleTimeString("ko-KR", { hour12: false })}</b>
      {" · "}
      {replay?.speed}배속
      {replayEntry.alert ? " · 알림 중" : null}
    </>
  ) :
    mode === "live" ? (
      <>
        지속 <b className="font-mono font-medium text-heading">{formatClock(durMs)}</b>
        {view.seated
          ? followAvatar
            ? " · 아바타와 같은 실시간 압력"
            : fromServer
              ? ` · ${modelLabel(hello?.model) ?? "서버"} 판단(1초 단위)`
              : " · 가까운 패턴"
          : null}
        {view.seated && fromServer && confidence !== null ? ` · 확신 ${Math.round(confidence * 100)}%` : null}
      </>
    ) : mode === "manual" ? (
      <>
        가장 가까운 패턴 <b className="font-mono font-medium text-heading">{sim && shownId ? `${Math.round(sim[shownId] * 100)}%` : "—"}</b>
      </>
    ) : (
      <>데모 · 예시 압력값</>
    );

  const postureName = !view.seated ? "자리 비움" : shownId ? POSTURE_LABELS[shownId] : "분류 전";
  useEffect(() => {
    postureNameRef.current = postureName;
  }, [postureName]);
  const status = {
    caption: replayEntry
      ? "리플레이"
      : mode === "live"
        ? followAvatar
          ? "실시간 압력"
          : fromServer
            ? "추정 자세"
            : "가까운 패턴"
        : mode === "manual"
          ? "가상 센서"
          : "자세 선택",
    // 처음 보는 사람도 알도록 자세 코드 대신 몸이 어떻게 됐는지 적는다(#71)
    code: "",
    name: !view.seated
      ? "자리 비움"
      : crossSide !== 0 && (shownId === "P0" || shownId === null)
        ? legCrossWords(crossSide).state
        : shownId
          ? POSTURE_WORDS[shownId].state
          : "분류 전",
    color: shownId ? POSTURE_COLORS[shownId] : "var(--color-muted)",
  };

  return (
    <div className="flex flex-col gap-5">
      <ConnectionNotice />
      <ActiveProfileBadge />
      <BaselineNotice />
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="min-w-0 lg:sticky lg:top-4 lg:flex-1">
          <div className="h-[70vh] min-h-[480px] lg:h-[min(80vh,760px)]">
            <LiveSeatScene
              frames={frameDisplay}
              grid={grid}
              backGrid={backGrid}
              backNorm={view.norm}
              lastSecondT={lastSecond?.t ?? null}
              motion={motion}
              matrix={view.matrix}
              cells={cells}
              legCross={mode === "manual" ? sliders.cross : 0}
              cop={view.cop}
              drive={drive}
              seated={view.seated}
              status={status}
              riskTime={mode === "live" && !replayEntry ? "real" : "demo"}
              onRisk={onRisk}
            />
          </div>
        </div>
        <aside className="flex min-w-0 flex-col gap-4 lg:w-[340px] lg:flex-none">
          <PosturePanel
            mode={mode}
            shownId={shownId}
            title={title}
            meta={meta}
            similarity={sim}
            headerRight={mode === "live" ? <ModelPicker /> : null}
            inference={liveNow ? (lastSecond?.inference ?? null) : null}
            modelName={modelLabel(hello?.model)}
            replay={liveNow ? (lastSecond?.replay ?? null) : null}
            replayScore={liveNow ? replayScore : null}
            avatarFollowsPosture={avatarFollowsPosture}
            crossSide={crossSide}
          />
          <SensorValuesPanel />
          {riskSnap ? <BodyRiskPanel snapshot={riskSnap} log={riskLog} onClear={() => setRiskLog([])} /> : null}
          <BalancePanel balance={view.balance} />
          <LivePressureMap
            frames={frameDisplay}
            grid={grid}
            back={backGrid}
            lastSecondT={lastSecond?.t ?? null}
            seated={view.seated}
            norm={view.norm}
            cop={view.cop}
            fromFront={rewired}
          />
          <DevToolsPanel
            mode={mode}
            onMode={(m) => {
              setReplay(null);
              setMode(m);
              if (m === "manual") setAuto(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
              if (m !== "pick") setDemo(false);
            }}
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
        </aside>
      </div>
      <TimelineCard entries={entries} replay={replay} controls={replayControls} />
    </div>
  );
}
