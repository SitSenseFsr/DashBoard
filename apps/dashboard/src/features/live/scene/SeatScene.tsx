"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bone, EyeOff, Palette, PersonStanding, User } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CenterOfPressure, PostureId } from "@/api/live/types";
import type { PostureWeights } from "@/lib/postureBlend";
import { allCells, barnesGrid, type Cell, cellsKey, makeBarnesKernel, sensorAxis } from "@/lib/barnes";
import { HEAT_GRADIENT_CSS, heatColor, heatRgb } from "@/lib/heatColor";
import {
  attachAnatomy,
  computeRisk,
  createRiskState,
  paintSkin,
  setupRiskSkin,
  updateAnatomy,
  type Anatomy,
  type Risk,
  type RiskAngles,
  type SkinWindow,
} from "./bodyRisk";
import { createArmIk, type ArmIk } from "./armIk";
import { createHandContact, type HandContact } from "./handContact";
import {
  FOLLOW_TAU,
  FOLLOW_TAU_LAGGED,
  LAGGED_BONES,
  TWEEN_LAG_MS,
  blendHands,
  copyHands,
  followFactor,
  lerpHands,
  placeArms,
  type Hands,
} from "./avatarMotion";
import { buildDesk, disposeDesk, updateDesk } from "./desk";
import { CHAIN, CROSS_POSES, LEG_BONES, POSES, SEAT, type Pose } from "./poses";
import { AVATAR_COLORS, useAvatarColor, useBaselineGhost, useDesk, useSceneQuality, type SceneQuality } from "./quality";

const MODEL_URL = "/models/xbot.glb";
const SKELETON_URL = "/models/skeleton.glb";
const POSTURE_ORDER = ["P0", "P1", "P2", "P3", "P4", "P5"] as const;
/** face: 시점 아이콘(작은 정육면체)에서 칠할 면. 기본 시점에서 앉은 사람의 앞은 화면 오른쪽 면이다 */
const VIEWS = [
  { label: "기본", face: "none", pos: [-2.15, 1.4, 2.5] },
  { label: "정면", face: "front", pos: [0, 1.2, 3.2] },
  { label: "측면", face: "side", pos: [-3.25, 1.05, 0.15] },
  { label: "위", face: "top", pos: [0.01, 3.7, 0.55] },
] as const;
const BODY_MODES = [
  { value: "solid", label: "인체", icon: <User className="size-4" fill="currentColor" aria-hidden /> },
  { value: "ghost", label: "반투명", icon: <User className="size-4" strokeDasharray="2.5 2.5" aria-hidden /> },
  { value: "off", label: "숨김", icon: <EyeOff className="size-4" aria-hidden /> },
] as const;
type BodyMode = (typeof BODY_MODES)[number]["value"];
/** 자동 모드: 2초 평균 fps가 이보다 낮은 구간이 두 번 이어지면 가벼운 모드로 바꾼다 */
const AUTO_LIGHT_FPS = 40;

/** 좌판 위 히트맵 크기(미터)와, 그 안에서 센서가 놓인 범위(0.15~0.85)의 반폭 */
const HEAT_W = SEAT.w - 0.02;
const HEAT_D = SEAT.d - 0.02;
const SENSOR_HALF_X = 0.35 * HEAT_W;
const SENSOR_HALF_Z = 0.35 * HEAT_D;
const HEAT_PX = 240;
/** 쿠션 눌림: 센서마다 가우시안 종 모양으로 파이고, 가장 깊은 곳이 이 깊이(미터)에 가까워진다 */
const DENT_MAX = 0.03;
/** 가우시안 폭(센서 간격 대비). 0.55면 이웃 센서 사이가 부드럽게 이어지고, 두 좌골 자리는 따로 보인다 */
const DENT_SIGMA = 0.55;
/** 테두리에서 이 폭(미터) 안쪽으로는 둥글게 내려가 쿠션 몸통 위 가장자리에 붙는다 */
const DENT_RIM = 0.022;
/** 압력 지도 면의 격자 칸 수(한 변) */
const DENT_SEG = 64;
/** 압력 지도 캔버스에서 테두리(쿠션 색)로 남길 폭(픽셀). 둥글게 내려가는 폭과 같다 */
const RIM_PX = Math.round((DENT_RIM * HEAT_PX) / HEAT_W);
/** 등판 센서 패드 한 변(미터)과, 이 값(0~1)보다 크면 눌린 것으로 보고 압력 색을 입히는 기준 */
const BACK_PAD = 0.075;
const BACK_PRESSED = 0.012;

/** 등판 센서. row 0 = 위, col 0 = 앉은 사람의 왼쪽. value는 0~1, 채널이 정해지지 않은 자리는 null */
export interface BackPads {
  rows: number;
  cols: number;
  pads: readonly { row: number; col: number; value: number | null }[];
}

export interface SeatSceneProps {
  /** 좌판 격자(4×4 또는 13개 배치의 5×5), matrix[row][col]. row 0 = 앞, col 0 = 앉은 사람의 왼쪽. 값 0~1 */
  matrix: number[][];
  /** 센서가 있는 칸. 없으면 모든 칸에 센서가 있다고 본다(4×4) */
  cells?: readonly Cell[];
  /** 등받이에 붙인 센서. 없으면 등받이에 아무것도 그리지 않는다 */
  back?: BackPads | null;
  cop: CenterOfPressure | null;
  /** 아바타를 움직이는 방법: 자세 하나로 전환하거나(pose), 자세별 가중치로 섞는다(blend) */
  drive: AvatarDrive;
  /** 다리 꼬기(blend일 때만): + = 오른다리를 위로, − = 왼다리를 위로, 크기 0~1. 기본 0 */
  legCross?: number;
  seated: boolean;
  /** 왼쪽 위 상태 표시(좁은 화면에서만 보인다) */
  status: { code: string; name: string; color: string; caption: string };
  /** 부위 부담 지속 시간: 실시간은 실제 시간, 데모·리플레이는 1초 = 1분 */
  riskTime?: "real" | "demo";
  /** 부위 부담 보기가 켜져 있는 동안 0.2초마다 부른다. 끄면 null */
  onRisk?: (snapshot: RiskSnapshot | null) => void;
}

export interface RiskSnapshot {
  /** 지속 시간 가중을 곱한 점수(막대·단계·로그) */
  risk: Risk;
  /** 시간 가중을 뺀 점수. 뼈는 이 값이 SHOW_FROM 이상일 때 보인다 */
  show: Risk;
  angles: RiskAngles;
  /** 해부학 골격: 불러오는 중 / 준비됨 / 실패(피부 색만 표시) */
  anatomy: "loading" | "ready" | "error";
}

export type AvatarDrive = { kind: "pose"; id: PostureId } | { kind: "blend"; weights: PostureWeights };

interface SceneApi {
  setTarget: (values: number[]) => void;
  setBack: (values: readonly (number | null)[]) => void;
  setCop: (cop: CenterOfPressure | null) => void;
  setDrive: (drive: AvatarDrive) => void;
  setLegCross: (cross: number) => void;
  setSeated: (seated: boolean) => void;
  setView: (i: number) => void;
  setBodyMode: (mode: BodyMode) => void;
  setRisk: (on: boolean) => void;
  setGhost: (on: boolean) => void;
  setAvatarColor: (hex: number) => void;
  setRiskTime: (t: "real" | "demo") => void;
  setQuality: (q: SceneQuality) => void;
  setDesk: (on: boolean) => void;
  setOnLight: (fn: (light: boolean, fps: number | null) => void) => void;
  setOnRisk: (fn: ((s: RiskSnapshot | null) => void) | undefined) => void;
  dispose: () => void;
}

/**
 * 3D 착석 뷰. 의자 좌판에 Barnes 보간 압력 지도를 입히고, 등받이에는 등판 센서 패드를 붙이고, 아바타(Xbot)를 움직인다.
 * 아바타는 자세 하나로 전환(pose)하거나, 압력에서 나눈 자세별 가중치로 섞어(blend) 연속으로 움직인다.
 * 드래그로 회전, 스크롤로 확대한다. 디자인 시안은 이슈 #29에 있다.
 */
export function SeatScene({ matrix, cells, back = null, cop, drive, legCross = 0, seated, status, riskTime = "real", onRisk }: SeatSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<SceneApi | null>(null);
  const [loading, setLoading] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState(0);
  const [bodyMode, setBodyMode] = useState<BodyMode>("solid");
  const [riskOn, setRiskOn] = useState(false);
  // 화질은 개발자 도구에서 고르고 브라우저에 저장한다
  const [quality] = useSceneQuality();
  // 책상: 개발자 도구에서 켜고 끄고 브라우저에 저장한다
  const [deskChoice] = useDesk();
  // 기준 자세 잔상: 켜고 끈 상태를 브라우저에 저장한다
  const [ghostChoice, setGhostChoice] = useBaselineGhost();
  const ghostOn = ghostChoice === "on";
  // 아바타 색: 팔레트에서 고르고 브라우저에 저장한다
  const [avatarColor, setAvatarColor] = useAvatarColor();
  const avatarHex = (AVATAR_COLORS.find((c) => c.value === avatarColor) ?? AVATAR_COLORS[0]).hex;
  const [lightInfo, setLightInfo] = useState<{ light: boolean; fps: number | null }>({ light: false, fps: null });
  const flat = useMemo(() => matrix.flat(), [matrix]);
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  const sensorCells = useMemo(() => cells ?? allCells(rows, cols), [cells, rows, cols]);
  const cellKey = cellsKey(sensorCells);
  // 등판 패드는 자리와 배선 여부가 바뀔 때만 다시 만든다. 값은 setBack으로 넘긴다
  const backKey = back ? `${back.rows}x${back.cols}:${back.pads.map((p) => `${p.row},${p.col},${p.value === null ? "-" : "+"}`).join(";")}` : "";
  const backValues = useMemo(() => back?.pads.map((p) => p.value) ?? [], [back]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !rows || !cols) return;
    const api = createScene(host, rows, cols, sensorCells, back, setLoading);
    apiRef.current = api;
    return () => {
      api.dispose();
      apiRef.current = null;
    };
    // 칸 목록은 cellKey로 비교한다. 배치가 바뀔 때만 장면을 다시 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cols, cellKey, backKey]);

  useEffect(() => apiRef.current?.setTarget(flat), [flat]);
  useEffect(() => apiRef.current?.setBack(backValues), [backValues, backKey]);
  useEffect(() => apiRef.current?.setCop(cop), [cop]);
  useEffect(() => apiRef.current?.setDrive(drive), [drive, loading]);
  useEffect(() => apiRef.current?.setLegCross(legCross), [legCross, loading]);
  useEffect(() => apiRef.current?.setSeated(seated), [seated, loading]);
  useEffect(() => apiRef.current?.setView(view), [view]);
  useEffect(() => apiRef.current?.setBodyMode(bodyMode), [bodyMode, loading]);
  useEffect(() => apiRef.current?.setOnRisk(onRisk), [onRisk, loading]);
  useEffect(() => apiRef.current?.setRiskTime(riskTime), [riskTime, loading]);
  useEffect(() => apiRef.current?.setRisk(riskOn), [riskOn, loading]);
  useEffect(() => apiRef.current?.setGhost(ghostOn), [ghostOn, loading]);
  useEffect(() => apiRef.current?.setAvatarColor(avatarHex), [avatarHex, loading]);
  useEffect(() => apiRef.current?.setOnLight((light, fps) => setLightInfo({ light, fps })), [loading]);
  useEffect(() => apiRef.current?.setQuality(quality), [quality, loading]);
  useEffect(() => apiRef.current?.setDesk(deskChoice === "on"), [deskChoice, loading]);


  return (
    <section
      aria-label="3D 착석 뷰"
      className="flex h-full min-h-[520px] flex-col overflow-hidden rounded-[18px] border border-card-border"
      style={{ background: "radial-gradient(ellipse at 50% 55%, #20252a 0%, #121417 72%)" }}
    >
      {/* 조작 줄: 3D 뷰 위에 띄우지 않고 따로 한 줄을 둬서 아바타를 가리지 않는다.
          왼쪽은 보는 방법(시점, 인체 표시, 색), 오른쪽은 분석 겹치기(기준 자세, 부위 부담). 좁으면 줄을 바꾼다 */}
      <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-2 border-b border-card-border bg-[rgba(14,16,18,0.6)] px-3 py-2.5">
        {/* 넓은 화면에서는 오른쪽 "현재 자세" 카드가 바로 옆에 있어 숨긴다. 좁은 화면에서는 카드가 아래로 내려가므로 보인다 */}
        <div
          aria-live="polite"
          className="flex basis-full items-center gap-2.5 px-1 pb-0.5 text-[13px] text-body lg:hidden"
        >
          <span className="size-2.5 rounded-full" style={{ background: status.color }} />
          {status.caption} {status.code ? <b className="font-mono font-semibold text-heading">{status.code}</b> : null}
          <strong className="text-[15px] text-heading">{status.name}</strong>
        </div>
        {/* 시점과 인체 표시는 아이콘 묶음 하나로 두고(이름은 툴팁), 색 고르기를 옆에 붙인다 */}
        <div className="flex items-center gap-1 rounded-[10px] border border-card-border bg-[rgba(14,16,18,0.82)] p-1">
          <IconSeg
            label="시점"
            options={VIEWS.map((v, i) => ({ value: i, label: v.label, icon: <ViewGlyph face={v.face} /> }))}
            value={view}
            onChange={setView}
          />
          <span aria-hidden className="mx-0.5 h-5 w-px bg-card-border" />
          <IconSeg label="인체 표시" options={BODY_MODES} value={bodyMode} onChange={setBodyMode} />
          <span aria-hidden className="mx-0.5 h-5 w-px bg-card-border" />
          <AvatarColorPicker value={avatarColor} onChange={setAvatarColor} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            aria-pressed={ghostOn}
            onClick={() => setGhostChoice(ghostOn ? "off" : "on")}
            title="바른 기준 자세(P0)를 파란 잔상으로 겹쳐 지금 자세와 비교합니다"
            className="flex h-[42px] items-center gap-1.5 rounded-[10px] border border-card-border bg-[rgba(14,16,18,0.82)] px-3 text-[13px] font-medium text-body transition-colors hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:border-[#24507a] aria-pressed:bg-[#132233] aria-pressed:text-[#8cc8ff]"
          >
            <PersonStanding className="size-4" aria-hidden />
            기준 자세 겹치기
          </button>
          <button
            type="button"
            aria-pressed={riskOn}
            onClick={() => setRiskOn((v) => !v)}
            className="flex h-[42px] items-center gap-1.5 rounded-[10px] border border-card-border bg-[rgba(14,16,18,0.82)] px-3 text-[13px] font-medium text-body transition-colors hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:border-[#6b4a22] aria-pressed:bg-[#2b2113] aria-pressed:text-warning"
          >
            <Bone className="size-4" aria-hidden />
            부위 부담 보기
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
      <div ref={hostRef} className="absolute inset-0 touch-none" />
      {loading !== "ready" ? (
        <div className="absolute inset-0 flex items-center justify-center text-[14px] text-body">
          {loading === "loading" ? "3D 모델 불러오는 중" : "3D 모델을 불러오지 못했습니다. 새로고침해 주세요."}
        </div>
      ) : null}

      <div className="absolute bottom-4 left-4 hidden max-w-[50%] rounded-xl border border-card-border bg-[rgba(14,16,18,0.78)] px-3.5 py-2.5 text-[12px] text-body sm:block">
        {riskOn ? (
          <>
            자세 습관 안내용 추정치이며 의료 진단이 아닙니다 · 골격 모델: BodyParts3D, © DBCLS,{" "}
            <a href="https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en" target="_blank" rel="noopener noreferrer" className="underline">
              CC BY-SA 2.1 JP
            </a>{" "}
            (면 수를 줄여 단순화함)
          </>
        ) : ghostOn ? (
          "파란 잔상 = 기준 자세(P0). 몸이 잔상에서 벗어난 만큼 기울어진 것입니다 · 드래그로 회전"
        ) : (
          "드래그로 회전 · Ctrl/⌘ + 스크롤로 확대"
        )}
      </div>
      {quality === "auto" && lightInfo.light ? (
        <span className="absolute bottom-[68px] right-4 rounded-lg border border-card-border bg-[rgba(14,16,18,0.78)] px-2.5 py-1.5 text-[11px] text-warning">
          느려서 가벼운 모드로 바꿨어요{lightInfo.fps !== null ? ` (${lightInfo.fps}fps)` : ""}
        </span>
      ) : null}
      <div className="absolute bottom-4 right-4 flex items-center gap-2.5 rounded-xl border border-card-border bg-[rgba(14,16,18,0.78)] px-3.5 py-2.5 font-mono text-[12px] text-body">
        <span>압력 0.00</span>
        <span className="h-2 w-[140px] rounded-full" style={{ background: HEAT_GRADIENT_CSS }} aria-hidden />
        <span>1.00</span>
      </div>
      </div>
    </section>
  );
}

const hexCss = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;

/** 아바타 색 고르기: 팔레트 버튼을 누르면 색 견본이 펼쳐진다. 바깥을 누르거나 Esc로 닫는다 */
function AvatarColorPicker({ value, onChange }: { value: string; onChange: (v: (typeof AVATAR_COLORS)[number]["value"]) => void }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const current = AVATAR_COLORS.find((c) => c.value === value) ?? AVATAR_COLORS[0];
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`아바타 색: ${current.label}`}
        title="아바타 색 바꾸기"
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-1.5 rounded-[7px] px-2 text-body transition-colors hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-expanded:bg-chip aria-expanded:text-heading"
      >
        <Palette className="size-4" aria-hidden />
        <span className="size-3.5 rounded-full border border-white/30" style={{ background: hexCss(current.hex) }} aria-hidden />
      </button>
      {open ? (
        <div
          role="radiogroup"
          aria-label="아바타 색"
          className="absolute left-0 top-[42px] z-20 grid w-[188px] grid-cols-4 gap-2 rounded-xl border border-card-border bg-[rgba(14,16,18,0.94)] p-3 shadow-lg"
        >
          {AVATAR_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={c.value === value}
              aria-label={c.label}
              title={c.label}
              onClick={() => {
                onChange(c.value);
                setOpen(false);
              }}
              className="size-9 rounded-full border-2 border-transparent transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-checked:border-heading"
              style={{ background: hexCss(c.hex) }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** 아이콘만 있는 선택 버튼 묶음. 이름은 aria-label과 툴팁(title)으로 준다 */
function IconSeg<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string; icon: ReactNode }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-label={o.label}
          title={`${label}: ${o.label}`}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="grid size-8 place-items-center rounded-[7px] text-body transition-colors hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:bg-chip aria-pressed:text-heading"
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}

const CUBE_FACES = {
  top: "8,1.5 14,5 8,8.5 2,5",
  side: "2,5 8,8.5 8,14.5 2,11",
  front: "8,8.5 14,5 14,11 8,14.5",
} as const;

/** 시점 아이콘: 작은 정육면체에서 바라보는 면을 칠한다. 기본 시점은 테두리만 그린다 */
function ViewGlyph({ face }: { face: keyof typeof CUBE_FACES | "none" }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
      {face !== "none" ? <polygon points={CUBE_FACES[face]} fill="currentColor" stroke="none" /> : null}
      <polygon points="8,1.5 14,5 14,11 8,14.5 2,11 2,5" />
      <polyline points="2,5 8,8.5 14,5" />
      <line x1="8" y1="8.5" x2="8" y2="14.5" />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------
// three.js 장면. React 바깥에서 돌고, 위 컴포넌트는 SceneApi로만 값을 넘긴다.

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function createScene(
  host: HTMLDivElement,
  rows: number,
  cols: number,
  cells: readonly Cell[],
  backSpec: BackPads | null,
  onLoad: (s: "loading" | "ready" | "error") => void,
): SceneApi {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const fullRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(fullRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = "block";
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
  camera.position.set(...VIEWS[0].pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.6, 0.08);
  controls.enableDamping = true;
  controls.minDistance = 1.4;
  controls.maxDistance = 5;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.enablePan = false;

  // 조명
  scene.add(new THREE.HemisphereLight(0xdfe8f5, 0x1d2024, 1.1));
  const key = new THREE.DirectionalLight(0xfff6ec, 2.4);
  key.position.set(-1.6, 3.0, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 1.6, bottom: -0.6 });
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xbcd2ff, 1.3);
  rim.position.set(1.8, 1.8, -2.2);
  scene.add(rim);

  // 바닥 그림자와 은은한 원판
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.42 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, "rgba(255,255,255,0.10)");
    grd.addColorStop(0.7, "rgba(255,255,255,0.03)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.6, 64),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.001;
    scene.add(disc);
  }

  // 의자: 사무용 의자 모양. 좌판(쿠션)은 압력 지도와 눌림 계산에 쓰는 SEAT 크기를 그대로 쓰고,
  // 그 아래 성형 셸·빛나는 띠, 감싸는 등받이, 가스 실린더와 다섯 갈래 받침을 코드로 만든다
  const chair = new THREE.Group();
  scene.add(chair);
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x1d2024, metalness: 0.1, roughness: 0.6 });
  const moldMat = new THREE.MeshPhysicalMaterial({
    color: 0x2a2f36,
    metalness: 0.2,
    roughness: 0.42,
    clearcoat: 0.6,
    clearcoatRoughness: 0.35,
  });
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xa7b0ba, metalness: 0.92, roughness: 0.24 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x15181c, metalness: 0.6, roughness: 0.4 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x0c2a2a,
    emissive: 0x38e0c8,
    emissiveIntensity: 0.55,
    roughness: 0.5,
  });
  const solid = <T extends THREE.Object3D>(o: T) => {
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true;
    });
    chair.add(o);
    return o;
  };

  // 좌판: 쿠션 몸통은 눌림 깊이만큼 낮게 두고, 그 위를 압력 지도 면(아래)이 덮는다
  const cushion = solid(
    new THREE.Mesh(new RoundedBoxGeometry(SEAT.w, SEAT.t - DENT_MAX, SEAT.d, 4, 0.018), shellMat),
  );
  cushion.position.set(0, SEAT.top - DENT_MAX - (SEAT.t - DENT_MAX) / 2, 0);
  const under = SEAT.top - SEAT.t;
  // 빛나는 띠(쿠션과 셸 사이 이음매)와 그 아래 성형 셸
  const glow = new THREE.Mesh(new RoundedBoxGeometry(SEAT.w + 0.012, 0.006, SEAT.d + 0.012, 3, 0.003), glowMat);
  glow.position.set(0, under - 0.002, 0);
  chair.add(glow);
  const mold = solid(new THREE.Mesh(new RoundedBoxGeometry(SEAT.w + 0.03, 0.03, SEAT.d + 0.03, 5, 0.014), moldMat));
  mold.position.set(0, under - 0.02, 0);

  // 등받이: 모서리가 둥근(스퀘클) 판을 양옆이 앞으로 감싸게 휘고, 허리 자리를 앞으로 볼록하게 민다
  const BACK = { w: SEAT.w - 0.01, h: 0.46, t: 0.034, y: SEAT.top + 0.31, z: -SEAT.d / 2 - 0.06, tilt: -0.2 };
  const backGeo = new THREE.BoxGeometry(BACK.w, BACK.h, BACK.t, 28, 24, 1);
  {
    const p = backGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      let y = p.getY(i);
      const u = x / (BACK.w / 2);
      const v = y / (BACK.h / 2);
      const inf = Math.max(Math.abs(u), Math.abs(v));
      if (inf > 1e-6) {
        const k = inf / Math.pow(Math.abs(u) ** 4 + Math.abs(v) ** 4, 1 / 4);
        x *= k;
        y *= k;
      }
      const wrap = 0.5 * x * x;
      const lumbar = 0.01 * Math.exp(-(((y + BACK.h * 0.18) / 0.07) ** 2));
      p.setXYZ(i, x, y, p.getZ(i) + wrap + lumbar);
    }
    backGeo.computeVertexNormals();
  }
  const back = solid(new THREE.Mesh(backGeo, [moldMat, moldMat, moldMat, moldMat, shellMat, moldMat]));
  back.position.set(0, BACK.y, BACK.z);
  back.rotation.x = BACK.tilt;

  // 등판 센서: 등받이 앞면의 휜 모양을 따라 붙인 패드. 눌리면 압력 색으로 빛나고, 채널이 정해지지 않은 자리는 흐리게 둔다.
  // 앉은 사람의 왼쪽이 +x, 위가 +y다(등받이 지역 좌표). 패드는 등받이의 자식이라 기울기를 따라간다
  const padGeo = new RoundedBoxGeometry(BACK_PAD, BACK_PAD, 0.004, 2, 0.002);
  const PAD_IDLE = new THREE.Color(0x56606c);
  const backPads = (backSpec?.pads ?? []).map((p) => {
    const fx = backSpec!.cols > 1 ? p.col / (backSpec!.cols - 1) : 0.5;
    const fy = backSpec!.rows > 1 ? p.row / (backSpec!.rows - 1) : 0.5;
    const x = (0.5 - fx) * 0.52 * BACK.w;
    const y = (0.5 - fy) * 0.5 * BACK.h;
    const wired = p.value !== null;
    const mat = new THREE.MeshStandardMaterial({
      color: PAD_IDLE,
      emissive: 0x000000,
      emissiveIntensity: 0.55,
      roughness: 0.55,
      transparent: !wired,
      opacity: wired ? 1 : 0.35,
    });
    const pad = new THREE.Mesh(padGeo, mat);
    // 등받이 앞면: 양옆이 앞으로 감싸고(0.5x²) 허리 자리가 볼록하다(위 backGeo와 같은 식)
    const lumbar = 0.01 * Math.exp(-(((y + BACK.h * 0.18) / 0.07) ** 2));
    pad.position.set(x, y, BACK.t / 2 + 0.5 * x * x + lumbar + 0.003);
    pad.rotation.y = -Math.atan(x);
    pad.receiveShadow = true;
    back.add(pad);
    return { mat, wired };
  });
  const backShown = backPads.map(() => 0);
  let backTarget = backShown.slice();
  const paintBack = () => {
    backPads.forEach(({ mat, wired }, i) => {
      const v = backShown[i];
      if (wired && v > BACK_PRESSED) {
        const [r, g, b] = heatRgb(v);
        mat.color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
        mat.emissive.copy(mat.color);
      } else {
        mat.color.copy(PAD_IDLE);
        mat.emissive.setRGB(0, 0, 0);
      }
    });
  };

  const tube = (pts: number[][], r: number, mat: THREE.Material) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
    return solid(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, r, 14, false), mat));
  };
  // 등받이 기둥: 좌판 뒤 아래에서 휘어 올라가 등받이 뒷면 가운데를 잡는다
  const backRear = BACK.z - BACK.t / 2 - 0.004;
  tube(
    [
      [0, under - 0.03, -0.12],
      [0, under - 0.035, -SEAT.d / 2 - 0.02],
      [0, SEAT.top + 0.02, backRear - 0.03],
      [0, BACK.y - 0.02, backRear + 0.012],
    ],
    0.016,
    darkMetal,
  );

  // 기계 장치, 가스 실린더, 다섯 갈래 받침과 바퀴
  const mech = solid(new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.045, 0.22, 3, 0.012), darkMetal));
  mech.position.set(0, under - 0.06, -0.01);
  const BASE_Y = 0.085;
  const sleeve = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.2, 28), darkMetal));
  sleeve.position.set(0, BASE_Y + 0.1 + 0.02, 0);
  const piston = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, under - 0.08 - (BASE_Y + 0.2), 24), alloyMat));
  piston.position.set(0, (under - 0.08 + BASE_Y + 0.22) / 2, 0);
  const hub = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.04, 32), alloyMat));
  hub.position.set(0, BASE_Y, 0);
  const LEG = 0.34;
  for (let k = 0; k < 5; k++) {
    // 한 갈래는 뒤로 두어 앞쪽 두 갈래가 발 사이를 피하게 한다
    const a = Math.PI + (k * 2 * Math.PI) / 5;
    const leg = new THREE.Group();
    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.03, LEG, 3, 0.012), alloyMat);
    arm.position.set(0, BASE_Y - 0.01, LEG / 2);
    arm.rotation.x = 0.07;
    const fork = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.032, 0.03, 2, 0.008), darkMetal);
    fork.position.set(0, 0.052, LEG - 0.012);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.034, 24), darkMetal);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(0, 0.026, LEG + 0.012);
    leg.add(arm, fork, wheel);
    leg.rotation.y = a;
    solid(leg);
  }

  // 책상: 아바타 앞(+z)에 놓는다. 상판이 유리라 좌판 압력 지도와 다리가 비쳐 보이고,
  // 모니터는 카메라가 정면으로 올 때만 비친다(렌더 루프의 updateDesk)
  const desk = buildDesk({ frame: alloyMat, dark: darkMetal, glow: glowMat });
  scene.add(desk);

  // 좌판 압력 지도: Barnes 보간 격자를 캔버스 텍스처로 입힌다
  const kernel = makeBarnesKernel(rows, cols, cells);
  const heatCanvas = document.createElement("canvas");
  heatCanvas.width = heatCanvas.height = HEAT_PX;
  const heatCtx = heatCanvas.getContext("2d")!;
  const heatTex = new THREE.CanvasTexture(heatCanvas);
  heatTex.colorSpace = THREE.SRGBColorSpace;
  const heatGeo = new THREE.PlaneGeometry(HEAT_W, HEAT_D, DENT_SEG, DENT_SEG);
  const heatPlane = new THREE.Mesh(
    heatGeo,
    new THREE.MeshStandardMaterial({
      map: heatTex,
      emissiveMap: heatTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.2,
      roughness: 0.7,
    }),
  );
  heatPlane.rotation.x = -Math.PI / 2;
  heatPlane.position.y = SEAT.top + 0.002;
  heatPlane.receiveShadow = true;
  chair.add(heatPlane);

  const n = kernel.n;
  const shown = new Array<number>(rows * cols).fill(0);
  let target = shown.slice();

  // 쿠션 눌림: 깊이 = DENT_MAX × (1 − e^(−1.6·F)), F = Σ 센서값 × e^(−d²/2σ²).
  // 센서 자리마다 가우시안 종을 더하고, 여러 개가 겹쳐도 DENT_MAX를 넘지 않게 부드럽게 눌러 둔다.
  // 좌표: 앉은 사람의 왼쪽이 +x, 앞이 +z(압력 중심 표시와 같다). 면은 x축으로 −90° 돌아 있어 지역 y = −z다.
  // 센서가 있는 칸(cells)마다 종을 놓는다. 종의 폭은 센서끼리 가장 가까운 거리의 평균에 맞춘다
  const xs = sensorAxis(cols).map((a) => (0.5 - a) * HEAT_W);
  const zs = sensorAxis(rows).map((a) => (0.5 - a) * HEAT_D);
  const cx = cells.map(([, c]) => xs[c]);
  const cz = cells.map(([r]) => zs[r]);
  const sensorCount = cells.length;
  let nearest = 0;
  for (let i = 0; i < sensorCount; i++) {
    let best = Infinity;
    for (let j = 0; j < sensorCount; j++) if (i !== j) best = Math.min(best, Math.hypot(cx[i] - cx[j], cz[i] - cz[j]));
    nearest += Number.isFinite(best) ? best : HEAT_W;
  }
  const spacing = sensorCount > 1 ? nearest / sensorCount : HEAT_W;
  const twoSigma2 = 2 * (DENT_SIGMA * spacing) ** 2;
  const gauss = (x: number, z: number, s: number) => Math.exp(-((x - cx[s]) ** 2 + (z - cz[s]) ** 2) / twoSigma2);
  const cellIndex = cells.map(([r, c]) => r * cols + c);
  const heatPos = heatGeo.attributes.position as THREE.BufferAttribute;
  const vCount = heatPos.count;
  const dentW = new Float32Array(vCount * sensorCount);
  const rimMask = new Float32Array(vCount);
  for (let v = 0; v < vCount; v++) {
    const x = heatPos.getX(v);
    const z = -heatPos.getY(v);
    for (let s = 0; s < sensorCount; s++) dentW[v * sensorCount + s] = gauss(x, z, s);
    const edge = Math.min(HEAT_W / 2 - Math.abs(x), HEAT_D / 2 - Math.abs(z));
    const t = Math.min(1, Math.max(0, edge / DENT_RIM));
    rimMask[v] = t * t * (3 - 2 * t);
  }
  const depthOf = (f: number) => DENT_MAX * (1 - Math.exp(-1.6 * f));
  const shapeCushion = () => {
    for (let v = 0; v < vCount; v++) {
      let f = 0;
      for (let s = 0; s < sensorCount; s++) f += dentW[v * sensorCount + s] * shown[cellIndex[s]];
      // 테두리는 쿠션 몸통 윗면(DENT_MAX 아래)보다 조금 더 내려가 몸통 안으로 들어간다(겹친 면이 깜빡이지 않게)
      heatPos.setZ(v, -(DENT_MAX + 0.01) * (1 - rimMask[v]) - depthOf(f) * rimMask[v]);
    }
    heatPos.needsUpdate = true;
    heatGeo.computeVertexNormals();
  };
  /** 좌판 위 (x, z) 지점이 파인 깊이. 압력 중심 표시를 면에 붙일 때 쓴다 */
  const depthAt = (x: number, z: number) => {
    let f = 0;
    for (let s = 0; s < sensorCount; s++) f += gauss(x, z, s) * shown[cellIndex[s]];
    return depthOf(f);
  };
  shapeCushion();

  const drawHeat = () => {
    const m = Array.from({ length: rows }, (_, r) => shown.slice(r * cols, r * cols + cols));
    const field = barnesGrid(kernel, m, "fade");
    const cell = HEAT_PX / n;
    heatCtx.clearRect(0, 0, HEAT_PX, HEAT_PX);
    // 캔버스 위쪽이 좌판 뒤, 왼쪽이 앉은 사람의 오른쪽이 되도록 두 축을 뒤집어 그린다
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        heatCtx.fillStyle = heatColor(field[(n - 1 - j) * n + (n - 1 - i)]);
        heatCtx.fillRect(Math.floor(i * cell), Math.floor(j * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
    heatCtx.strokeStyle = "rgba(255,255,255,0.12)";
    heatCtx.lineWidth = 1;
    heatCtx.beginPath();
    for (let k = 1; k < n; k++) {
      const p = Math.round(k * cell) + 0.5;
      heatCtx.moveTo(p, 0);
      heatCtx.lineTo(p, HEAT_PX);
      heatCtx.moveTo(0, p);
      heatCtx.lineTo(HEAT_PX, p);
    }
    heatCtx.stroke();
    heatCtx.globalCompositeOperation = "destination-in";
    heatCtx.beginPath();
    heatCtx.roundRect(RIM_PX, RIM_PX, HEAT_PX - 2 * RIM_PX, HEAT_PX - 2 * RIM_PX, 16);
    heatCtx.fill();
    // 둥글게 내려가는 테두리와 모서리 바깥은 쿠션 색으로 칠해, 압력 지도는 윗면에만 보이게 한다
    heatCtx.globalCompositeOperation = "destination-over";
    heatCtx.fillStyle = "#1d2024";
    heatCtx.fillRect(0, 0, HEAT_PX, HEAT_PX);
    heatCtx.globalCompositeOperation = "source-over";
    heatTex.needsUpdate = true;
  };
  drawHeat();

  // 압력 중심
  const copMarker = new THREE.Group();
  copMarker.add(
    new THREE.Mesh(new THREE.SphereGeometry(0.014, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff })),
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.024, 0.031, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  copMarker.add(ring);
  const COP_Y = SEAT.top + 0.012;
  copMarker.position.y = COP_Y;
  copMarker.visible = false;
  chair.add(copMarker);
  const copTarget = new THREE.Vector3(0, COP_Y, 0);

  // 아바타
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xd3d8de,
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.25,
    clearcoatRoughness: 0.6,
  });
  const bones: Record<string, THREE.Bone> = {};
  const rest: Record<string, THREE.Quaternion> = {};
  let model: THREE.Object3D | null = null;
  // 기준 자세 잔상: 아바타를 복제해 P0 자세로 세워 두는 반투명 인형
  const ghostMat = new THREE.MeshStandardMaterial({
    color: 0x6fb6ff,
    emissive: 0x1d5a99,
    emissiveIntensity: 0.6,
    roughness: 0.6,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    // 아바타와 겹치는 부분은 뒤로 밀어 가려지게 한다. 아바타가 벗어난 부분만 잔상으로 보인다
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
  let ghost: THREE.Object3D | null = null;
  let ghostOn = false;
  let hipsRest: THREE.Vector3 | null = null;
  const baked = new Map<string, { q: Record<string, THREE.Quaternion>; pos: THREE.Vector3 }>();
  let bodyMode: BodyMode = "solid";
  let seated = true;
  // 부위 부담 보기(#33)
  const riskState = createRiskState(performance.now());
  const driveWeights = [1, 0, 0, 0, 0, 0];
  const riskWeights = [1, 0, 0, 0, 0, 0];
  /**
   * 부담 표에 쓸 비율은 화면의 아바타 자세와 같다. 부위 부담 보기를 켜도 아바타는 실시간 압력대로 움직이고
   * (예전에는 서버 확정 자세로 고정해 움직이지 않았다), 서버 판단을 따르려면 개발자 도구에서 "판단한 자세"를 고른다
   */
  const syncRiskWeights = () => {
    POSTURE_ORDER.forEach((_, i) => (riskWeights[i] = driveWeights[i]));
  };
  let riskOn = false;
  let minutesPerSecond = 1 / 60;
  let onRisk: ((s: RiskSnapshot | null) => void) | undefined;
  let skins: SkinWindow[] = [];
  let anatomy: Anatomy | null = null;
  let anatomyState: RiskSnapshot["anatomy"] = "loading";
  let anatomyRequested = false;
  let lastPaint = 0;
  let lastEmit = 0;
  const SKIN_BASE = new THREE.Color(0xd3d8de);
  let currentPosture: string = "P0";
  // blend 모드: 자세별 가중치로 섞은 목표 자세를 매 프레임 조금씩 따라간다
  let driveKind: AvatarDrive["kind"] = "pose";
  let blendWeights: PostureWeights | null = null;
  // 다리 꼬기(+ = 오른다리 위, − = 왼다리 위). blend 목표의 다리 뼈만 꼰 자세 쪽으로 돌린다
  let legCross = 0;
  const follow = {
    q: {} as Record<string, THREE.Quaternion>,
    pos: new THREE.Vector3(),
    hands: copyHands(POSES.P0.hands),
    ready: false,
  };
  // 지금 손을 올린 허벅지 위 자리. 팔은 섞지 않고 매 프레임 이 자리에서 다시 구한다(#54 2단계)
  const hands: Hands = copyHands(POSES.P0.hands);
  let tween: {
    from: Record<string, THREE.Quaternion>;
    fromPos: THREE.Vector3;
    fromHands: Hands;
    to: { q: Record<string, THREE.Quaternion>; pos: THREE.Vector3 };
    toHands: Hands;
    t0: number;
    dur: number;
  } | null = null;

  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _pq = new THREE.Quaternion();
  const _wq = new THREE.Quaternion();
  /** 뼈를 월드 방향 dir로 겨눈다(부모 기준 회전으로 바꿔 넣는다) */
  const aim = (name: string, child: string, dir: THREE.Vector3 | undefined) => {
    const b = bones[name];
    const c = bones[child];
    if (!b || !c || !dir || !b.parent) return;
    b.updateWorldMatrix(true, true);
    b.getWorldPosition(_a);
    c.getWorldPosition(_b);
    _q.setFromUnitVectors(_b.sub(_a).normalize(), dir);
    b.getWorldQuaternion(_wq);
    b.parent.getWorldQuaternion(_pq);
    b.quaternion.copy(_pq.invert().multiply(_q.multiply(_wq)));
    b.updateWorldMatrix(false, true);
  };
  let contact: HandContact | null = null;
  let arms: ArmIk | null = null;
  const applyPose = (p: Pose) => {
    if (!model || !hipsRest) return;
    for (const name in rest) bones[name].quaternion.copy(rest[name]);
    bones.Hips.position.copy(hipsRest);
    model.position.set(0, 0, 0);
    model.updateMatrixWorld(true);
    for (const [name, child] of CHAIN) aim(name, child, p.dirs[name]);
    bones.Hips.getWorldPosition(_a);
    model.position.set(p.hips[0] - _a.x, p.hips[1] - _a.y, p.hips[2] - _a.z);
    model.updateMatrixWorld(true);
    // 몸통과 다리가 자리를 잡은 뒤에 손을 허벅지에 올리고 팔 각도를 구한다
    if (contact) arms?.solve(p.hands, contact.thighs);
    for (const s of ["Left", "Right"] as const) Object.assign(hands[s], p.hands[s]);
  };
  const applyGhost = () => {
    if (ghost) ghost.visible = ghostOn && seated;
  };
  const applyBodyMode = () => {
    const ghost = bodyMode === "ghost";
    // 부위 부담 보기: 정점별 투명도로 투영 창을 낸다
    const xwin = riskOn && anatomy !== null;
    bodyMat.transparent = ghost || xwin;
    bodyMat.opacity = ghost ? 0.26 : 1;
    bodyMat.needsUpdate = true;
    if (model) {
      model.visible = bodyMode !== "off" && seated;
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = !ghost;
      });
    }
  };
  /** 미리 계산한 자세들을 가중치로 섞어 follow에 넣는다(쿼터니언은 누적 비율로 차례로 slerp) */
  const computeBlend = () => {
    const base = baked.get("P0");
    if (!blendWeights || !base) return;
    const w = blendWeights;
    for (const name in rest) {
      const q = follow.q[name] ?? (follow.q[name] = new THREE.Quaternion());
      q.copy(base.q[name]);
      let acc = w.P0;
      for (const id of ["P1", "P2", "P3", "P4", "P5"] as const) {
        const target = baked.get(id);
        if (!target || w[id] <= 1e-4) continue;
        acc += w[id];
        q.slerp(target.q[name], w[id] / acc);
      }
      const cross = baked.get(legCross > 0 ? "cross-R" : "cross-L");
      if (cross && Math.abs(legCross) > 1e-3 && LEG_BONES.has(name)) q.slerp(cross.q[name], Math.min(1, Math.abs(legCross)));
    }
    follow.pos.set(0, 0, 0);
    for (const [id, b] of baked) follow.pos.addScaledVector(b.pos, w[id as PostureId] ?? 0);
    blendHands(w, follow.hands);
    // 다리를 꼬면 손 자리도 꼰 자세 쪽으로 옮긴다(위 다리 위, 아래 다리 바깥). 팔이 다리 속에 묻혀 떨리지 않게 한다
    if (Math.abs(legCross) > 1e-3) {
      lerpHands(follow.hands, CROSS_POSES[legCross > 0 ? "R" : "L"].hands, Math.min(1, Math.abs(legCross)), follow.hands);
    }
    follow.ready = true;
  };
  const startTween = (id: string) => {
    const to = baked.get(id);
    if (!model || !to) return;
    const from: Record<string, THREE.Quaternion> = {};
    for (const name in rest) from[name] = bones[name].quaternion.clone();
    tween = {
      from,
      fromPos: model.position.clone(),
      fromHands: copyHands(hands),
      to,
      toHands: copyHands(POSES[id as PostureId].hands),
      t0: performance.now(),
      dur: reduceMotion ? 1 : 900,
    };
  };

  let disposed = false;

  // 화질: 가벼운 모드면 해상도 배율 1, 그림자 끔, 피부 칠하기 간격 늘림. 자동이면 느릴 때 스스로 켠다
  let quality: SceneQuality = "auto";
  let autoLight = false;
  let light = false;
  let onLight: ((light: boolean, fps: number | null) => void) | undefined;
  const lightHooks: Array<(light: boolean) => void> = [];
  let fpsFrames = 0;
  let fpsSince = performance.now();
  let slowWindows = 0;
  let lastFps: number | null = null;
  const applyQuality = () => {
    const next = quality === "light" || (quality === "auto" && autoLight);
    if (next !== light) {
      light = next;
      renderer.setPixelRatio(light ? 1 : fullRatio);
      key.castShadow = !light;
      resize();
      lightHooks.forEach((h) => h(light));
    }
    onLight?.(light, lastFps);
  };
  let lastFrame = performance.now();
  /** 프레임 사이가 1초 넘게 비면 화면이 가려졌거나 멈춘 것으로 보고 그 구간은 재지 않는다(아주 느린 기기도 1초에 한 장은 그린다) */
  const STALL_MS = 1000;
  const measureFps = (now: number) => {
    const gap = now - lastFrame;
    lastFrame = now;
    if (gap > STALL_MS) {
      fpsFrames = 0;
      fpsSince = now;
      slowWindows = 0;
      return;
    }
    fpsFrames++;
    const dt = now - fpsSince;
    if (dt < 2000) return;
    lastFps = Math.round((fpsFrames * 1000) / dt);
    fpsFrames = 0;
    fpsSince = now;
    if (quality !== "auto" || autoLight || document.hidden) return;
    slowWindows = lastFps < AUTO_LIGHT_FPS ? slowWindows + 1 : 0;
    if (slowWindows >= 2) {
      autoLight = true;
      applyQuality();
    }
  };
  new GLTFLoader()
    .loadAsync(MODEL_URL)
    .then((gltf) => {
      if (disposed) return;
      model = gltf.scene;
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.material = bodyMat;
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.frustumCulled = false;
        }
        const bone = o as THREE.Bone;
        if (bone.isBone) {
          const name = bone.name.replace("mixamorig", "").replace(":", "");
          bones[name] = bone;
          rest[name] = bone.quaternion.clone();
        }
      });
      hipsRest = bones.Hips.position.clone();
      // 잔상은 손 접촉·팔 IK·해부학 골격을 붙이기 전에 복제한다(뼈와 메시만 있다)
      ghost = cloneSkinned(model);
      ghost.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.material = ghostMat;
          mesh.castShadow = mesh.receiveShadow = false;
          mesh.renderOrder = 1;
        }
      });
      ghost.visible = false;
      scene.add(model);
      // 팔 IK는 기준 자세(T 포즈)에서 팔과 손바닥 방향을 재므로 자세를 잡기 전에 만든다
      arms = createArmIk(bones);
      // 자세마다 뼈 회전값을 미리 계산해 둔다. 손이 다리나 좌판에 파묻힌 자세는 팔을 들어 꺼낸다
      applyPose(POSES.P0);
      contact = createHandContact(model, bones);
      for (const [id, p] of Object.entries(POSES)) {
        applyPose(p);
        contact?.resolve();
        const q: Record<string, THREE.Quaternion> = {};
        for (const name in rest) q[name] = bones[name].quaternion.clone();
        baked.set(id, { q, pos: model.position.clone() });
      }
      // 다리 꼬기는 다리 뼈만 쓴다. 위치(pos)는 섞지 않으므로 follow.pos 계산에서 가중치가 0이다
      for (const [side, p] of Object.entries(CROSS_POSES)) {
        applyPose(p);
        const q: Record<string, THREE.Quaternion> = {};
        for (const name in rest) q[name] = bones[name].quaternion.clone();
        baked.set(`cross-${side}`, { q, pos: model.position.clone() });
      }
      // 잔상을 기준 자세(P0)로 세운다. 뼈 이름은 원본과 같다
      const p0 = baked.get("P0");
      if (ghost && p0) {
        const ghostBones: Record<string, THREE.Bone> = {};
        ghost.traverse((o) => {
          const bone = o as THREE.Bone;
          if (bone.isBone) ghostBones[bone.name.replace("mixamorig", "").replace(":", "")] = bone;
        });
        for (const name in p0.q) ghostBones[name]?.quaternion.copy(p0.q[name]);
        ghostBones.Hips?.position.copy(hipsRest);
        ghost.position.copy(p0.pos);
        scene.add(ghost);
        applyGhost();
      }
      applyPose(POSES[currentPosture as PostureId]);
      contact?.resolve();
      if (driveKind === "blend") computeBlend();
      skins = setupRiskSkin(model, bodyMat);
      applyBodyMode();
      onLoad("ready");
      if (riskOn) loadAnatomy();
    })
    .catch(() => {
      if (!disposed) onLoad("error");
    });

  /** 해부학 골격은 처음 켤 때 한 번만 불러온다(약 1.6 MB) */
  const loadAnatomy = () => {
    if (anatomyRequested || !model) return;
    anatomyRequested = true;
    anatomyState = "loading";
    new GLTFLoader()
      .loadAsync(SKELETON_URL)
      .then((g) => {
        if (disposed || !model) return;
        anatomy = attachAnatomy(g.scene, model, bones, rest);
        anatomyState = "ready";
        applyBodyMode();
      })
      .catch(() => {
        anatomyState = "error";
      });
  };

  const stepRisk = (now: number) => {
    if (!model) return;
    computeRisk(riskState, bones, riskWeights, shown, now, minutesPerSecond);
    const on = riskOn && seated && bodyMode !== "off";
    if (anatomy) updateAnatomy(anatomy, riskState.show, on);
    if (riskOn && now - lastPaint > (light ? 250 : 100)) {
      paintSkin(skins, riskState.show, on, anatomy !== null, SKIN_BASE);
      lastPaint = now;
    }
    if (riskOn && onRisk && now - lastEmit > 200) {
      lastEmit = now;
      onRisk({ risk: { ...riskState.risk }, show: { ...riskState.show }, angles: { ...riskState.angles }, anatomy: anatomyState });
    }
  };

  // 시점 전환
  let camTween: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number } | null = null;

  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.9 ? 46 : 32;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  // 그냥 스크롤하면 페이지가 내려가고, Ctrl/⌘ + 스크롤일 때만 확대한다.
  // 캡처 단계에서 막아 OrbitControls가 휠을 받지 못하게 한다.
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation();
  };
  host.addEventListener("wheel", onWheel, { capture: true });

  let lastStep = performance.now();
  renderer.setAnimationLoop((now: number) => {
    measureFps(now);
    // 탭이 가려졌다 돌아오면 dt가 커진다. 0.1초로 묶어 한 번에 튀지 않게 한다
    const dt = Math.min(0.1, (now - lastStep) / 1000);
    lastStep = now;
    if (tween && model) {
      // 몸통이 먼저 움직이고 목·머리는 TWEEN_LAG_MS 늦게 따라간다. 팔은 손 자리에서 다시 구하므로 섞지 않는다
      const lag = reduceMotion ? 0 : TWEEN_LAG_MS;
      const k = ease(Math.min(1, (now - tween.t0) / tween.dur));
      const kl = ease(Math.max(0, Math.min(1, (now - tween.t0 - lag) / tween.dur)));
      for (const name in rest) {
        bones[name].quaternion.slerpQuaternions(tween.from[name], tween.to.q[name], LAGGED_BONES.has(name) ? kl : k);
      }
      model.position.lerpVectors(tween.fromPos, tween.to.pos, k);
      lerpHands(tween.fromHands, tween.toHands, k, hands);
      placeArms(model, arms, contact, hands);
      if (kl >= 1) tween = null;
    } else if (driveKind === "blend" && follow.ready && model) {
      // 프레임 수가 아니라 시간으로 따라간다. 화면이 느려도 같은 시간에 같은 만큼 움직인다
      const f = reduceMotion ? 1 : followFactor(dt, FOLLOW_TAU);
      const fl = reduceMotion ? 1 : followFactor(dt, FOLLOW_TAU_LAGGED);
      for (const name in rest) bones[name].quaternion.slerp(follow.q[name], LAGGED_BONES.has(name) ? fl : f);
      model.position.lerp(follow.pos, f);
      lerpHands(hands, follow.hands, f, hands);
      placeArms(model, arms, contact, hands);
    }
    if (camTween) {
      const k = ease(Math.min(1, (now - camTween.t0) / camTween.dur));
      camera.position.lerpVectors(camTween.from, camTween.to, k);
      if (k >= 1) camTween = null;
    }
    let moved = false;
    for (let i = 0; i < shown.length; i++) {
      const d = target[i] - shown[i];
      if (Math.abs(d) > 0.002) {
        shown[i] += d * 0.12;
        moved = true;
      }
    }
    if (moved) {
      drawHeat();
      shapeCushion();
    }
    let backMoved = false;
    for (let i = 0; i < backShown.length; i++) {
      const d = backTarget[i] - backShown[i];
      if (Math.abs(d) > 0.002) {
        backShown[i] += d * 0.12;
        backMoved = true;
      }
    }
    if (backMoved) paintBack();
    copMarker.position.lerp(copTarget, reduceMotion ? 1 : 0.15);
    copMarker.position.y = COP_Y - depthAt(copMarker.position.x, copMarker.position.z);
    stepRisk(now);
    controls.update();
    if (desk.visible) updateDesk(desk, camera);
    renderer.render(scene, camera);
  });

  return {
    setTarget(values) {
      target = values.slice(0, rows * cols).map((v) => (Number.isFinite(v) ? v : 0));
      while (target.length < rows * cols) target.push(0);
    },
    setBack(values) {
      backTarget = backShown.map((_, i) => {
        const v = values[i];
        return typeof v === "number" && Number.isFinite(v) ? v : 0;
      });
    },
    setCop(c) {
      copMarker.visible = c !== null;
      if (c) copTarget.set(-c.x * SENSOR_HALF_X, copMarker.position.y, -c.y * SENSOR_HALF_Z);
    },
    setLegCross(cross) {
      legCross = Number.isFinite(cross) ? Math.max(-1, Math.min(1, cross)) : 0;
      if (driveKind === "blend") computeBlend();
    },
    setDrive(drive) {
      if (drive.kind === "blend") {
        driveKind = "blend";
        tween = null;
        blendWeights = drive.weights;
        POSTURE_ORDER.forEach((id, i) => (driveWeights[i] = drive.weights[id] ?? 0));
        syncRiskWeights();
        computeBlend();
        return;
      }
      // 모델을 불러오기 전에 바뀐 자세는 currentPosture로 기억했다가 불러온 뒤 바로 적용한다
      const wasBlend = driveKind === "blend";
      driveKind = "pose";
      POSTURE_ORDER.forEach((id, i) => (driveWeights[i] = id === drive.id ? 1 : 0));
      syncRiskWeights();
      if (drive.id === currentPosture && !wasBlend) return;
      currentPosture = drive.id;
      startTween(drive.id);
    },
    setSeated(s) {
      seated = s;
      applyBodyMode();
      applyGhost();
    },
    setAvatarColor(hex) {
      bodyMat.color.setHex(hex);
      // 부위 부담 색칠은 정점 색을 이 바탕색으로 나눠 쓰므로 같이 바꾼다
      SKIN_BASE.copy(bodyMat.color);
      if (skins.length) paintSkin(skins, riskState.show, riskOn && seated && bodyMode !== "off", anatomy !== null, SKIN_BASE);
    },
    setGhost(on) {
      ghostOn = on;
      applyGhost();
    },
    setView(i) {
      camTween = {
        from: camera.position.clone(),
        to: new THREE.Vector3(...VIEWS[i].pos),
        t0: performance.now(),
        dur: reduceMotion ? 1 : 800,
      };
    },
    setBodyMode(mode) {
      bodyMode = mode;
      applyBodyMode();
    },
    setRisk(on) {
      if (on === riskOn) return;
      riskOn = on;
      if (on) loadAnatomy();
      applyBodyMode();
      if (driveKind === "blend") computeBlend();
      paintSkin(skins, riskState.show, on, anatomy !== null, SKIN_BASE);
      if (!on) {
        if (anatomy) updateAnatomy(anatomy, riskState.show, false);
        onRisk?.(null);
      }
    },
    setRiskTime(t) {
      minutesPerSecond = t === "real" ? 1 / 60 : 1;
    },
    setQuality(q) {
      quality = q;
      if (q !== "auto") autoLight = false;
      slowWindows = 0;
      applyQuality();
    },
    setDesk(on) {
      desk.visible = on;
    },
    setOnLight(fn) {
      onLight = fn;
      fn(light, lastFps);
    },
    setOnRisk(fn) {
      onRisk = fn;
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      host.removeEventListener("wheel", onWheel, { capture: true });
      controls.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m.dispose());
        }
      });
      disposeDesk(desk);
      heatTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
