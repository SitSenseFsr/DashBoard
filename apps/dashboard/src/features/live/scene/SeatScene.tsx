"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { CenterOfPressure, PostureId } from "@/api/live/types";
import type { PostureWeights } from "@/lib/postureBlend";
import { barnesGrid, makeBarnesKernel } from "@/lib/barnes";
import { HEAT_GRADIENT_CSS, heatColor } from "@/lib/heatColor";
import {
  attachAnatomy,
  CAUTION,
  computeRisk,
  createRiskState,
  LABEL_BONE,
  paintSkin,
  REGION_LABELS,
  RISK_KEYS,
  riskLevel,
  setupRiskSkin,
  updateAnatomy,
  type Anatomy,
  type Risk,
  type RiskAngles,
  type SkinWindow,
} from "./bodyRisk";
import { CHAIN, POSES, SEAT, type Pose } from "./poses";

const MODEL_URL = "/models/xbot.glb";
const SKELETON_URL = "/models/skeleton.glb";
const POSTURE_ORDER = ["P0", "P1", "P2", "P3", "P4", "P5"] as const;
const VIEWS = [
  { label: "기본", pos: [-2.15, 1.4, 2.5] },
  { label: "정면", pos: [0, 1.2, 3.2] },
  { label: "측면", pos: [-3.25, 1.05, 0.15] },
  { label: "위", pos: [0.01, 3.7, 0.55] },
] as const;
const BODY_MODES = [
  { value: "solid", label: "인체" },
  { value: "ghost", label: "반투명" },
  { value: "off", label: "숨김" },
] as const;
type BodyMode = (typeof BODY_MODES)[number]["value"];

/** 좌판 위 히트맵 크기(미터)와, 그 안에서 센서가 놓인 범위(0.15~0.85)의 반폭 */
const HEAT_W = SEAT.w - 0.02;
const HEAT_D = SEAT.d - 0.02;
const SENSOR_HALF_X = 0.35 * HEAT_W;
const SENSOR_HALF_Z = 0.35 * HEAT_D;
const HEAT_PX = 240;

export interface SeatSceneProps {
  /** 좌판 4×4, matrix[row][col]. row 0 = 앞, col 0 = 앉은 사람의 왼쪽. 값 0~1 */
  matrix: number[][];
  cop: CenterOfPressure | null;
  /** 아바타를 움직이는 방법: 자세 하나로 전환하거나(pose), 자세별 가중치로 섞는다(blend) */
  drive: AvatarDrive;
  seated: boolean;
  /** 왼쪽 위 상태 표시 */
  status: { code: string; name: string; color: string; caption: string };
  /** 부위 부담 지속 시간: 실시간은 실제 시간, 데모·리플레이는 1초 = 1분 */
  riskTime?: "real" | "demo";
  /** 부위 부담 보기가 켜져 있는 동안 0.2초마다 부른다. 끄면 null */
  onRisk?: (snapshot: RiskSnapshot | null) => void;
}

export interface RiskSnapshot {
  risk: Risk;
  angles: RiskAngles;
  /** 해부학 골격: 불러오는 중 / 준비됨 / 실패(피부 색만 표시) */
  anatomy: "loading" | "ready" | "error";
}

export type AvatarDrive = { kind: "pose"; id: PostureId } | { kind: "blend"; weights: PostureWeights };

interface SceneApi {
  setTarget: (values: number[]) => void;
  setCop: (cop: CenterOfPressure | null) => void;
  setDrive: (drive: AvatarDrive) => void;
  setSeated: (seated: boolean) => void;
  setView: (i: number) => void;
  setBodyMode: (mode: BodyMode) => void;
  setRisk: (on: boolean) => void;
  setRiskTime: (t: "real" | "demo") => void;
  setOnRisk: (fn: ((s: RiskSnapshot | null) => void) | undefined) => void;
  dispose: () => void;
}

/**
 * 3D 착석 뷰. 의자 좌판에 Barnes 보간 압력 지도를 입히고, 아바타(Xbot)를 움직인다.
 * 아바타는 자세 하나로 전환(pose)하거나, 압력에서 나눈 자세별 가중치로 섞어(blend) 연속으로 움직인다.
 * 드래그로 회전, 스크롤로 확대한다. 디자인 시안은 이슈 #29에 있다.
 */
export function SeatScene({ matrix, cop, drive, seated, status, riskTime = "real", onRisk }: SeatSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<SceneApi | null>(null);
  const [loading, setLoading] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState(0);
  const [bodyMode, setBodyMode] = useState<BodyMode>("solid");
  const [riskOn, setRiskOn] = useState(false);
  const flat = useMemo(() => matrix.flat(), [matrix]);
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !rows || !cols) return;
    const api = createScene(host, rows, cols, setLoading);
    apiRef.current = api;
    return () => {
      api.dispose();
      apiRef.current = null;
    };
  }, [rows, cols]);

  useEffect(() => apiRef.current?.setTarget(flat), [flat]);
  useEffect(() => apiRef.current?.setCop(cop), [cop]);
  useEffect(() => apiRef.current?.setDrive(drive), [drive, loading]);
  useEffect(() => apiRef.current?.setSeated(seated), [seated, loading]);
  useEffect(() => apiRef.current?.setView(view), [view]);
  useEffect(() => apiRef.current?.setBodyMode(bodyMode), [bodyMode, loading]);
  useEffect(() => apiRef.current?.setOnRisk(onRisk), [onRisk, loading]);
  useEffect(() => apiRef.current?.setRiskTime(riskTime), [riskTime, loading]);
  useEffect(() => apiRef.current?.setRisk(riskOn), [riskOn, loading]);


  return (
    <section
      aria-label="3D 착석 뷰"
      className="relative h-full min-h-[520px] overflow-hidden rounded-[18px] border border-card-border"
      style={{ background: "radial-gradient(ellipse at 50% 55%, #20252a 0%, #121417 72%)" }}
    >
      <div ref={hostRef} className="absolute inset-0 touch-none" />
      {loading !== "ready" ? (
        <div className="absolute inset-0 flex items-center justify-center text-[14px] text-body">
          {loading === "loading" ? "3D 모델 불러오는 중" : "3D 모델을 불러오지 못했습니다. 새로고침해 주세요."}
        </div>
      ) : null}

      <div className="absolute right-4 top-4 flex flex-wrap justify-end gap-2">
        <Seg label="시점" options={VIEWS.map((v, i) => ({ value: i, label: v.label }))} value={view} onChange={setView} />
        <Seg label="인체 표시" options={BODY_MODES} value={bodyMode} onChange={setBodyMode} />
        <button
          type="button"
          aria-pressed={riskOn}
          onClick={() => setRiskOn((v) => !v)}
          className="h-[34px] rounded-[10px] border border-card-border bg-[rgba(14,16,18,0.78)] px-3 text-[12px] font-medium text-body hover:text-heading aria-pressed:border-[#6b4a22] aria-pressed:bg-[#2b2113] aria-pressed:text-warning"
        >
          부위 부담 보기
        </button>
      </div>

      <div
        aria-live="polite"
        className="absolute left-4 top-4 flex items-center gap-2.5 rounded-xl border border-card-border bg-[rgba(14,16,18,0.78)] px-3.5 py-2.5 text-[13px] text-body"
      >
        <span className="size-2.5 rounded-full" style={{ background: status.color }} />
        {status.caption} <b className="font-mono font-semibold text-heading">{status.code}</b>
        <strong className="text-[15px] text-heading">{status.name}</strong>
      </div>

      <div className="absolute bottom-4 left-4 hidden max-w-[50%] rounded-xl border border-card-border bg-[rgba(14,16,18,0.78)] px-3.5 py-2.5 text-[12px] text-body sm:block">
        {riskOn ? (
          <>
            자세 습관 안내용 추정치이며 의료 진단이 아닙니다 · 골격 모델: BodyParts3D, © DBCLS,{" "}
            <a href="https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en" target="_blank" rel="noopener noreferrer" className="underline">
              CC BY-SA 2.1 JP
            </a>
          </>
        ) : (
          "드래그로 회전 · Ctrl/⌘ + 스크롤로 확대"
        )}
      </div>
      <div className="absolute bottom-4 right-4 flex items-center gap-2.5 rounded-xl border border-card-border bg-[rgba(14,16,18,0.78)] px-3.5 py-2.5 font-mono text-[12px] text-body">
        <span>압력 0.00</span>
        <span className="h-2 w-[140px] rounded-full" style={{ background: HEAT_GRADIENT_CSS }} aria-hidden />
        <span>1.00</span>
      </div>
    </section>
  );
}

function Seg<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-1 rounded-[10px] border border-card-border bg-[rgba(14,16,18,0.82)] p-1"
    >
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="h-9 rounded-[7px] px-3 text-[13px] font-medium text-body transition-colors hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-pressed:bg-chip aria-pressed:text-heading"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// three.js 장면. React 바깥에서 돌고, 위 컴포넌트는 SceneApi로만 값을 넘긴다.

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function createScene(
  host: HTMLDivElement,
  rows: number,
  cols: number,
  onLoad: (s: "loading" | "ready" | "error") => void,
): SceneApi {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

  // 의자
  const chair = new THREE.Group();
  scene.add(chair);
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, metalness: 0.65, roughness: 0.35 });
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x1d2024, metalness: 0.1, roughness: 0.6 });
  const cushion = new THREE.Mesh(new RoundedBoxGeometry(SEAT.w, SEAT.t, SEAT.d, 4, 0.018), shellMat);
  cushion.position.set(0, SEAT.top - SEAT.t / 2, 0);
  cushion.castShadow = cushion.receiveShadow = true;
  chair.add(cushion);
  const back = new THREE.Mesh(new RoundedBoxGeometry(SEAT.w - 0.02, 0.36, 0.03, 4, 0.012), shellMat);
  back.position.set(0, SEAT.top + 0.3, -SEAT.d / 2 - 0.035);
  back.rotation.x = -0.16;
  back.castShadow = back.receiveShadow = true;
  chair.add(back);
  const tube = (a: number[], b: number[], r = 0.011) => {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 16), frameMat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    m.castShadow = true;
    chair.add(m);
  };
  const hx = SEAT.w / 2 - 0.03;
  const hz = SEAT.d / 2 - 0.03;
  const under = SEAT.top - SEAT.t;
  for (const sx of [-1, 1]) {
    tube([sx * hx, under, hz], [sx * (hx + 0.03), 0.01, hz + 0.05]);
    tube([sx * hx, under, -hz], [sx * (hx + 0.03), 0.01, -hz - 0.04]);
    tube([sx * (hx + 0.03), 0.01, hz + 0.05], [sx * (hx + 0.03), 0.01, -hz - 0.04]);
    tube([sx * hx, under, -hz], [sx * (hx - 0.01), SEAT.top + 0.14, -SEAT.d / 2 - 0.05]);
  }
  tube([-hx, under, hz - 0.02], [hx, under, hz - 0.02], 0.009);
  tube([-hx, under, -hz + 0.02], [hx, under, -hz + 0.02], 0.009);

  // 좌판 압력 지도: Barnes 보간 격자를 캔버스 텍스처로 입힌다
  const kernel = makeBarnesKernel(rows, cols);
  const heatCanvas = document.createElement("canvas");
  heatCanvas.width = heatCanvas.height = HEAT_PX;
  const heatCtx = heatCanvas.getContext("2d")!;
  const heatTex = new THREE.CanvasTexture(heatCanvas);
  heatTex.colorSpace = THREE.SRGBColorSpace;
  const heatPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(HEAT_W, HEAT_D),
    new THREE.MeshStandardMaterial({
      map: heatTex,
      emissiveMap: heatTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.35,
      roughness: 0.7,
      transparent: true,
    }),
  );
  heatPlane.rotation.x = -Math.PI / 2;
  heatPlane.position.y = SEAT.top + 0.002;
  heatPlane.receiveShadow = true;
  chair.add(heatPlane);

  const n = kernel.n;
  const shown = new Array<number>(rows * cols).fill(0);
  let target = shown.slice();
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
    heatCtx.roundRect(0, 0, HEAT_PX, HEAT_PX, 18);
    heatCtx.fill();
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
  copMarker.position.y = SEAT.top + 0.012;
  copMarker.visible = false;
  chair.add(copMarker);
  const copTarget = new THREE.Vector3(0, copMarker.position.y, 0);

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
  let hipsRest: THREE.Vector3 | null = null;
  const baked = new Map<string, { q: Record<string, THREE.Quaternion>; pos: THREE.Vector3 }>();
  let bodyMode: BodyMode = "solid";
  let seated = true;
  // 부위 부담 보기(#33)
  const riskState = createRiskState(performance.now());
  const riskWeights = [1, 0, 0, 0, 0, 0];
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
  const follow = { q: {} as Record<string, THREE.Quaternion>, pos: new THREE.Vector3(), ready: false };
  let tween: {
    from: Record<string, THREE.Quaternion>;
    fromPos: THREE.Vector3;
    to: { q: Record<string, THREE.Quaternion>; pos: THREE.Vector3 };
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
    }
    follow.pos.set(0, 0, 0);
    for (const [id, b] of baked) follow.pos.addScaledVector(b.pos, w[id as PostureId] ?? 0);
    follow.ready = true;
  };
  const startTween = (id: string) => {
    const to = baked.get(id);
    if (!model || !to) return;
    const from: Record<string, THREE.Quaternion> = {};
    for (const name in rest) from[name] = bones[name].quaternion.clone();
    tween = { from, fromPos: model.position.clone(), to, t0: performance.now(), dur: reduceMotion ? 1 : 900 };
  };

  let disposed = false;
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
      scene.add(model);
      // 자세마다 뼈 회전값을 미리 계산해 둔다
      for (const [id, p] of Object.entries(POSES)) {
        applyPose(p);
        const q: Record<string, THREE.Quaternion> = {};
        for (const name in rest) q[name] = bones[name].quaternion.clone();
        baked.set(id, { q, pos: model.position.clone() });
      }
      applyPose(POSES[currentPosture as PostureId]);
      if (driveKind === "blend") computeBlend();
      skins = setupRiskSkin(model, bodyMat);
      applyBodyMode();
      onLoad("ready");
      if (riskOn) loadAnatomy();
    })
    .catch(() => {
      if (!disposed) onLoad("error");
    });

  /** 해부학 골격은 처음 켤 때 한 번만 불러온다(약 5 MB) */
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

  // 설명 라벨(주의 이상 부위 상위 3개). 뼈 왼쪽에 두어 투영된 뼈를 가리지 않는다
  const labelRenderer = new CSS2DRenderer();
  Object.assign(labelRenderer.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
  host.appendChild(labelRenderer.domElement);
  const labels = [0, 1, 2].map(() => {
    const el = document.createElement("div");
    Object.assign(el.style, {
      padding: "4px 8px",
      borderRadius: "7px",
      fontSize: "12px",
      fontWeight: "600",
      whiteSpace: "nowrap",
      boxShadow: "0 2px 10px rgba(0,0,0,0.35)",
    });
    const o = new CSS2DObject(el);
    o.center.set(1.12, 0.5);
    o.visible = false;
    scene.add(o);
    return o;
  });
  const updateLabels = (on: boolean) => {
    const list = RISK_KEYS.filter((k) => riskState.risk[k] >= CAUTION)
      .sort((a, b) => riskState.risk[b] - riskState.risk[a])
      .slice(0, 3);
    labels.forEach((o, i) => {
      const k = list[i];
      o.visible = on && !!k;
      if (!k) return;
      const b = bones[LABEL_BONE[k]];
      if (!b) return;
      b.getWorldPosition(o.position);
      if (k === "ischL" || k === "ischR") o.position.y -= 0.1;
      if (k === "hipL" || k === "hipR") {
        bones[k === "hipL" ? "LeftUpLeg" : "RightUpLeg"].getWorldPosition(_a);
        o.position.lerp(_a, 0.3);
      }
      const level = riskLevel(riskState.risk[k]);
      o.element.textContent = `${REGION_LABELS[k]} 부담 ${level}`;
      o.element.style.background = level === "높음" ? "#e5484d" : "#f2b263";
      o.element.style.color = level === "높음" ? "#fff" : "#1b1408";
    });
  };
  const stepRisk = (now: number) => {
    if (!model) return;
    computeRisk(riskState, bones, riskWeights, shown, now, minutesPerSecond);
    const on = riskOn && seated && bodyMode !== "off";
    if (anatomy) updateAnatomy(anatomy, riskState.risk, on);
    if (riskOn && now - lastPaint > 100) {
      paintSkin(skins, riskState.risk, on, anatomy !== null, SKIN_BASE);
      lastPaint = now;
    }
    updateLabels(on);
    if (riskOn && onRisk && now - lastEmit > 200) {
      lastEmit = now;
      onRisk({ risk: { ...riskState.risk }, angles: { ...riskState.angles }, anatomy: anatomyState });
    }
  };

  // 시점 전환
  let camTween: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number } | null = null;

  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    labelRenderer.setSize(w, h);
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

  renderer.setAnimationLoop((now: number) => {
    if (tween && model) {
      const k = ease(Math.min(1, (now - tween.t0) / tween.dur));
      for (const name in rest) bones[name].quaternion.slerpQuaternions(tween.from[name], tween.to.q[name], k);
      model.position.lerpVectors(tween.fromPos, tween.to.pos, k);
      if (k >= 1) tween = null;
    } else if (driveKind === "blend" && follow.ready && model) {
      const f = reduceMotion ? 1 : 0.12;
      for (const name in rest) bones[name].quaternion.slerp(follow.q[name], f);
      model.position.lerp(follow.pos, f);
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
    if (moved) drawHeat();
    copMarker.position.lerp(copTarget, reduceMotion ? 1 : 0.15);
    stepRisk(now);
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  });

  return {
    setTarget(values) {
      target = values.slice(0, rows * cols).map((v) => (Number.isFinite(v) ? v : 0));
      while (target.length < rows * cols) target.push(0);
    },
    setCop(c) {
      copMarker.visible = c !== null;
      if (c) copTarget.set(-c.x * SENSOR_HALF_X, copMarker.position.y, -c.y * SENSOR_HALF_Z);
    },
    setDrive(drive) {
      if (drive.kind === "blend") {
        driveKind = "blend";
        tween = null;
        blendWeights = drive.weights;
        POSTURE_ORDER.forEach((id, i) => (riskWeights[i] = drive.weights[id] ?? 0));
        computeBlend();
        return;
      }
      // 모델을 불러오기 전에 바뀐 자세는 currentPosture로 기억했다가 불러온 뒤 바로 적용한다
      const wasBlend = driveKind === "blend";
      driveKind = "pose";
      POSTURE_ORDER.forEach((id, i) => (riskWeights[i] = id === drive.id ? 1 : 0));
      if (drive.id === currentPosture && !wasBlend) return;
      currentPosture = drive.id;
      startTween(drive.id);
    },
    setSeated(s) {
      seated = s;
      applyBodyMode();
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
      paintSkin(skins, riskState.risk, on, anatomy !== null, SKIN_BASE);
      if (!on) {
        updateLabels(false);
        if (anatomy) updateAnatomy(anatomy, riskState.risk, false);
        onRisk?.(null);
      }
    },
    setRiskTime(t) {
      minutesPerSecond = t === "real" ? 1 / 60 : 1;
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
      heatTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      labelRenderer.domElement.remove();
    },
  };
}
