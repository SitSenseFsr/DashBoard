import * as THREE from "three";

/**
 * 부위 부담 보기(#33). 자세에 따라 부담이 커질 수 있는 부위를 점수로 추정하고,
 * 주의 이상인 부위 주변 피부만 투명하게 해서 안쪽 해부학 뼈가 비쳐 보이게 한다.
 *
 * - 몸통·목: REBA(Rapid Entire Body Assessment)의 각도 구간을 빌려 점수화한다
 * - 골반·좌골·고관절·어깨: 자세별 부담 표를 자세 비율대로 섞고, 좌골은 실제 좌판 압력도 반영한다
 * - 의료 진단이 아닌 자세 습관 안내용 추정치다. 임계값은 데모용이라 실측으로 다시 보정한다
 *
 * 골격 모델: BodyParts3D, © The Database Center for Life Science, CC BY-SA 2.1 JP
 * (OrganUI skeleton-3d가 고른 242개 메시를 한 번 더 단순화, #52). public/models/ATTRIBUTION.md 참고.
 */

export const RISK_KEYS = ["neck", "thoracic", "lumbar", "sacrum", "ischL", "ischR", "hipL", "hipR", "shL", "shR"] as const;
export type RiskKey = (typeof RISK_KEYS)[number];
export type Risk = Record<RiskKey, number>;

export const REGION_LABELS: Record<RiskKey, string> = {
  neck: "목(경추)",
  thoracic: "등 위쪽(흉추)",
  lumbar: "허리(요추)",
  sacrum: "꼬리뼈·골반",
  ischL: "왼쪽 엉덩이(좌골)",
  ischR: "오른쪽 엉덩이(좌골)",
  hipL: "왼쪽 고관절",
  hipR: "오른쪽 고관절",
  shL: "왼쪽 어깨",
  shR: "오른쪽 어깨",
};

/** 부담 단계 경계 */
export const CAUTION = 0.4;
export const HIGH = 0.65;
/** 뼈가 나타나기 시작하는 값과 선명해지는 값 */
export const SHOW_FROM = 0.36;
const FULL_AT = 0.46;

export const riskLevel = (t: number) => (t >= HIGH ? "높음" : t >= CAUTION ? "주의" : "낮음");

/** 자세별 부담 표: [꼬리뼈·골반, 좌골L, 좌골R, 고관절L, 고관절R, 어깨L, 어깨R], 행은 P0~P5 */
const POSE_TABLE = [
  [0.15, 0.25, 0.25, 0.1, 0.1, 0.1, 0.1],
  [0.2, 0.15, 0.15, 0.25, 0.25, 0.35, 0.35],
  [0.7, 0.45, 0.45, 0.15, 0.15, 0.15, 0.15],
  [0.3, 0.6, 0.15, 0.65, 0.15, 0.15, 0.55],
  [0.3, 0.15, 0.6, 0.15, 0.65, 0.55, 0.15],
  [0.8, 0.4, 0.4, 0.3, 0.3, 0.35, 0.35],
];

const RISK_STOPS = [
  [0, 143, 163, 184],
  [0.4, 232, 194, 90],
  [0.7, 240, 122, 58],
  [1, 255, 51, 51],
] as const;

export function riskRGB(t: number): [number, number, number] {
  const x = clamp01(t);
  for (let i = 1; i < RISK_STOPS.length; i++) {
    if (x <= RISK_STOPS[i][0]) {
      const a = RISK_STOPS[i - 1];
      const b = RISK_STOPS[i];
      const k = (x - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  return [255, 51, 51];
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const deg = (r: number) => (r * 180) / Math.PI;

export interface RiskAngles {
  /** 몸통 앞(+)/뒤(−) 굽힘 */
  flex: number;
  /** 몸통 옆 기울기 */
  side: number;
  /** 목 앞 기울기 */
  neck: number;
  /** 아래·위 척추 방향 차이(등 굽음) */
  curve: number;
  trunkScore: number;
  neckScore: number;
  /** 같은 자세가 이어진 분 */
  minutes: number;
}

export interface RiskState {
  /** 지속 시간 가중을 곱한 점수: 막대, 단계, 로그에 쓴다 */
  risk: Risk;
  /** 지속 시간 가중을 빼고 자세·각도·압력만 본 점수: 뼈와 피부 투영 창에 쓴다(자세를 바꿀 때 뼈가 흐려지지 않게) */
  show: Risk;
  angles: RiskAngles;
  dominant: number;
  domSince: number;
}

export function createRiskState(now: number): RiskState {
  return {
    risk: Object.fromEntries(RISK_KEYS.map((k) => [k, 0])) as Risk,
    show: Object.fromEntries(RISK_KEYS.map((k) => [k, 0])) as Risk,
    angles: { flex: 0, side: 0, neck: 0, curve: 0, trunkScore: 1, neckScore: 1, minutes: 0 },
    dominant: 0,
    domSince: now,
  };
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();

/**
 * 한 프레임의 부위 부담을 갱신한다.
 * @param weights P0~P5 자세 비율(합 1)
 * @param pressure 좌판 16개 값(행 우선, row 0 = 앞, col 0 = 왼쪽, 0~1)
 * @param minutesPerSecond 지속 시간 가속. 실사용 1/60, 데모 1(1초 = 1분)
 */
export function computeRisk(
  s: RiskState,
  bones: Record<string, THREE.Bone>,
  weights: readonly number[],
  pressure: readonly number[],
  now: number,
  minutesPerSecond: number,
): void {
  if (!bones.Hips || !bones.Neck || !bones.HeadTop_End || !bones.Spine2) return;
  bones.Hips.getWorldPosition(_v1);
  bones.Neck.getWorldPosition(_v2);
  bones.HeadTop_End.getWorldPosition(_v3);
  const trunk = _v2.clone().sub(_v1);
  const neckV = _v3.clone().sub(_v2);
  const a = s.angles;
  a.flex = deg(Math.atan2(trunk.z, trunk.y));
  a.side = deg(Math.atan2(trunk.x, trunk.y));
  a.neck = deg(Math.atan2(neckV.z, neckV.y));
  bones.Spine.getWorldPosition(_v3);
  bones.Spine1.getWorldPosition(_v4);
  const lower = _v4.clone().sub(_v3).normalize();
  bones.Spine2.getWorldPosition(_v3);
  const upper = _v2.clone().sub(_v3).normalize();
  a.curve = deg(lower.angleTo(upper));

  // REBA 몸통: 0~5° 1점, 5~20° 2점, 20~60° 3점, 60° 초과 4점, 뒤로 20° 초과 3점, 옆 기울기 10° 초과 +1
  const af = Math.abs(a.flex);
  let ts = af < 5 ? 1 : af < 20 ? 2 : a.flex > 0 ? (af < 60 ? 3 : 4) : 3;
  if (Math.abs(a.side) > 10) ts += 1;
  // 목(수직 기준 앞 기울기): 10° 이하 1점, 10~25° 2점, 25° 초과 3점, 옆 기울기 10° 초과 +1
  const an = Math.abs(a.neck);
  let ns = an <= 10 ? 1 : an <= 25 ? 2 : 3;
  if (Math.abs(a.side) > 10) ns = Math.min(3, ns + 1);
  a.trunkScore = ts;
  a.neckScore = ns;
  const curveBonus = clamp01((a.curve - 12) / 30);

  const tab = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) tab[j] += (weights[i] ?? 0) * POSE_TABLE[i][j];
  // 좌골은 실제 압력도 반영: 뒤쪽 두 줄의 좌/우 최댓값
  const p = (i: number) => pressure[i] ?? 0;
  const pL = Math.max(p(8), p(9), p(12), p(13));
  const pR = Math.max(p(10), p(11), p(14), p(15));
  const pressRisk = (x: number) => clamp01((x - 0.6) / 0.35) * 0.8;

  let top = 0;
  for (let i = 1; i < 6; i++) if ((weights[i] ?? 0) > (weights[top] ?? 0)) top = i;
  if (top !== s.dominant) {
    s.dominant = top;
    s.domSince = now;
  }
  a.minutes = ((now - s.domSince) / 1000) * minutesPerSecond;
  const dur = 0.8 + 0.2 * clamp01(a.minutes / 15);

  const base: Risk = {
    lumbar: 0.08 + ((ts - 1) / 4) * 0.8 + curveBonus * 0.65,
    thoracic: 0.08 + ((ts - 1) / 4) * 0.55 + curveBonus * 0.6,
    neck: 0.08 + ((ns - 1) / 2) * 0.85 + curveBonus * 0.15,
    sacrum: tab[0],
    ischL: Math.max(tab[1], pressRisk(pL)),
    ischR: Math.max(tab[2], pressRisk(pR)),
    hipL: tab[3],
    hipR: tab[4],
    shL: tab[5],
    shR: tab[6],
  };
  for (const k of RISK_KEYS) {
    s.risk[k] += (clamp01(base[k] * dur) - s.risk[k]) * 0.15;
    s.show[k] += (clamp01(base[k]) - s.show[k]) * 0.15;
  }
}

/* ---------- 피부 투영 창 ---------- */

/** 아바타 뼈대 구간 주변 거리로 피부 정점마다 부위 소속도를 미리 계산한다. [부위, 구간들(시작, 끝, 끝까지 비율), σ(m)] */
const WIN_REGIONS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string, number]>, number]> = [
  ["neck", [["Neck", "Head", 1]], 0.075],
  ["thoracic", [["Spine1", "Neck", 1]], 0.15],
  ["lumbar", [["Hips", "Spine1", 1]], 0.13],
  ["pelvis", [["Hips", "LeftUpLeg", 1], ["Hips", "RightUpLeg", 1]], 0.13],
  ["hipL", [["LeftUpLeg", "LeftLeg", 0.45]], 0.08],
  ["hipR", [["RightUpLeg", "RightLeg", 0.45]], 0.08],
  ["shL", [["LeftShoulder", "LeftArm", 1]], 0.075],
  ["shR", [["RightShoulder", "RightArm", 1]], 0.075],
];

function winRisk(k: string, risk: Risk): number {
  if (k === "pelvis") return Math.max(risk.sacrum, risk.ischL, risk.ischR);
  return risk[k as RiskKey] ?? 0;
}

function distToSeg(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  const t = clamp01(p.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

export interface SkinWindow {
  col: THREE.BufferAttribute;
  w: Float32Array;
}

/** 아바타 스킨 메시에 RGBA 정점 색을 달고, 정점별 부위 소속도를 계산한다(기본 자세 기준, 피부가 뼈를 따라 움직이므로 유지된다) */
export function setupRiskSkin(model: THREE.Object3D, bodyMat: THREE.Material & { vertexColors: boolean }): SkinWindow[] {
  const skins: SkinWindow[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const pos = mesh.geometry.attributes.position;
    const n = pos.count;
    const col = new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4);
    mesh.geometry.setAttribute("color", col);
    const bp: Record<string, THREE.Vector3> = {};
    mesh.skeleton.bones.forEach((b, i) => {
      bp[b.name.replace("mixamorig", "").replace(":", "")] = new THREE.Vector3().setFromMatrixPosition(
        mesh.skeleton.boneInverses[i].clone().invert(),
      );
    });
    // 이 메시의 단위 → 미터 환산(골반~목 0.46 m 기준)
    const unit = bp.Hips && bp.Neck ? bp.Hips.distanceTo(bp.Neck) / 0.46 : 1;
    const R = WIN_REGIONS.length;
    const w = new Float32Array(n * R);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
      WIN_REGIONS.forEach(([, segs, sig], r) => {
        let d = Infinity;
        for (const [a, b, f] of segs) {
          if (bp[a] && bp[b]) d = Math.min(d, distToSeg(v, bp[a], bp[a].clone().lerp(bp[b], f)));
        }
        const x = d / (sig * unit);
        w[i * R + r] = Math.exp(-x * x);
      });
    }
    skins.push({ col, w });
  });
  bodyMat.vertexColors = true;
  bodyMat.needsUpdate = true;
  return skins;
}

/**
 * 피부를 칠한다. 부담이 큰 부위 주변은 부담 색으로 물들이고, 뼈 투영이 가능하면(anatomyReady)
 * 주의 이상인 부위 주변 피부만 투명하게 만든다: 투명도 = 1 − min(1, 소속도 × 노출도 × 1.6) × 0.92
 */
export function paintSkin(skins: SkinWindow[], risk: Risk, on: boolean, anatomyReady: boolean, base: THREE.Color): void {
  const R = WIN_REGIONS.length;
  const rr = WIN_REGIONS.map(([k]) => winRisk(k, risk));
  const vis = rr.map((t) => clamp01((t - SHOW_FROM) / 0.1));
  for (const s of skins) {
    const arr = s.col.array as Float32Array;
    const n = s.col.count;
    for (let v = 0; v < n; v++) {
      let r = 0;
      let win = 0;
      if (on) {
        for (let j = 0; j < R; j++) {
          const ww = s.w[v * R + j];
          r = Math.max(r, ww * rr[j]);
          win = Math.max(win, ww * vis[j]);
        }
      }
      const k = clamp01((r - 0.3) / 0.55) * 0.6;
      const c = riskRGB(r);
      arr[v * 4] = (base.r * (1 - k) + Math.pow(c[0] / 255, 2.2) * k) / base.r;
      arr[v * 4 + 1] = (base.g * (1 - k) + Math.pow(c[1] / 255, 2.2) * k) / base.g;
      arr[v * 4 + 2] = (base.b * (1 - k) + Math.pow(c[2] / 255, 2.2) * k) / base.b;
      arr[v * 4 + 3] = on && anatomyReady ? 1 - clamp01(win * 1.6) * 0.92 : 1;
    }
    s.col.needsUpdate = true;
  }
}

/* ---------- 해부학 골격 부착 ---------- */

const IVORY = new THREE.Color(0xe9dfc9);

function anatRegion(n: string): string | null {
  const side = n.startsWith("left-") ? "L" : n.startsWith("right-") ? "R" : "";
  if (/vertebra-c|atlas|axis|disc-c/.test(n)) return "neck";
  if (/bone$|maxilla|mandible|vomer|concha|hyoid/.test(n) && !/hip-bone|metacarpal|metatarsal/.test(n)) return "skull";
  if (/vertebra-t|rib|sternum|xiphoid|costal|disc-t/.test(n)) return "thoracic";
  if (/vertebra-l|disc-l/.test(n)) return "lumbar";
  if (n === "sacrum") return "sacrum";
  if (/hip-bone/.test(n)) return "pelvis" + side;
  if (/femur/.test(n)) return "hip" + side;
  if (/clavicle|scapula|humerus/.test(n)) return "sh" + side;
  return null;
}

/** 뼈 메시를 붙일 아바타 뼈 */
function anatParent(n: string): string {
  const S = n.startsWith("left-") ? "Left" : "Right";
  if (/clavicle|scapula/.test(n)) return S + "Shoulder";
  if (/humerus/.test(n)) return S + "Arm";
  if (/radius|ulna/.test(n)) return S + "ForeArm";
  if (/scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal|finger|thumb/.test(n)) return S + "Hand";
  if (/femur/.test(n)) return S + "UpLeg";
  if (/patella|tibia|fibula/.test(n)) return S + "Leg";
  if (/talus|calcaneus|navicular|cuboid|cuneiform|metatarsal|toe|sesamoid/.test(n)) return S + "Foot";
  if (/hip-bone/.test(n) || n === "sacrum" || /fourth-lumbar|fifth-lumbar|disc-l3-l4|disc-l4-l5|disc-l5-s1/.test(n)) return "Hips";
  if (/lumbar|disc-l1-l2|disc-l2-l3|disc-t12-l1/.test(n)) return "Spine";
  if (/(seventh|eighth|ninth|tenth|eleventh|twelfth)-(thoracic|rib|costal)|xiphoid|lower-costal|disc-t(6|7|8|9|10|11)-/.test(n)) return "Spine1";
  if (/thoracic|rib|sternum|costal|disc-t|disc-c7-t1/.test(n)) return "Spine2";
  if (/vertebra-c|atlas|axis|disc-c/.test(n)) return "Neck";
  return "Head";
}

function regionRisk(k: string, risk: Risk): number {
  if (k === "skull" || k === "none") return 0;
  if (k === "pelvisL") return Math.max(risk.sacrum, risk.ischL);
  if (k === "pelvisR") return Math.max(risk.sacrum, risk.ischR);
  return risk[k as RiskKey] ?? 0;
}

/** 메시 정점에서 축 방향 양 끝(상위·하위 frac) 평균점 */
function ends(mesh: THREE.Mesh, axis: "x" | "y" | "z", frac = 0.05) {
  const p = mesh.geometry.attributes.position;
  const n = p.count;
  const vals = new Float32Array(n);
  for (let i = 0; i < n; i++) vals[i] = axis === "y" ? p.getY(i) : axis === "z" ? p.getZ(i) : p.getX(i);
  const sorted = Float32Array.from(vals).sort();
  const lo = sorted[Math.floor(n * frac)];
  const hi = sorted[Math.floor(n * (1 - frac))];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    if (vals[i] >= hi) {
      a.x += p.getX(i);
      a.y += p.getY(i);
      a.z += p.getZ(i);
      na++;
    }
    if (vals[i] <= lo) {
      b.x += p.getX(i);
      b.y += p.getY(i);
      b.z += p.getZ(i);
      nb++;
    }
  }
  return { hi: a.divideScalar(Math.max(1, na)), lo: b.divideScalar(Math.max(1, nb)) };
}

/** 축 방향을 첫 축으로 하는 직교 기저(앞쪽 +z 기준으로 비틀림 고정) */
function basis(axis: THREE.Vector3): THREE.Matrix4 {
  const e1 = axis.clone().normalize();
  const f = new THREE.Vector3(0, 0, 1);
  if (Math.abs(e1.dot(f)) > 0.95) f.set(0, 1, 0);
  const e2 = f.sub(e1.clone().multiplyScalar(f.dot(e1))).normalize();
  const e3 = new THREE.Vector3().crossVectors(e1, e2);
  return new THREE.Matrix4().makeBasis(e1, e2, e3);
}

/** p→q 구간을 a→b 구간에 맞추는 닮음 변환 */
function similarity(p: THREE.Vector3, q: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): THREE.Matrix4 {
  const s = a.distanceTo(b) / Math.max(1e-6, p.distanceTo(q));
  const R = basis(b.clone().sub(a)).multiply(basis(q.clone().sub(p)).transpose());
  return new THREE.Matrix4()
    .makeTranslation(a.x, a.y, a.z)
    .multiply(R)
    .multiply(new THREE.Matrix4().makeScale(s, s, s))
    .multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
}

export interface Anatomy {
  meshes: THREE.Mesh[];
  mats: Map<string, THREE.MeshStandardMaterial>;
}

/**
 * 해부학 골격 메시를 아바타 뼈대에 구간별로 붙인다. 아바타를 잠시 기본 T자세로 돌려 부착 변환을 계산한 뒤 원래 자세로 되돌린다.
 * 몸통은 양쪽 고관절 중심 → T1 위쪽을 아바타 고관절 중심 → Neck에 맞추는 닮음 변환 하나, 팔다리는 구간마다 닮음 변환이다.
 * 붙인 뒤에는 기존 자세 코드(뼈 회전)만으로 골격이 함께 움직인다.
 */
export function attachAnatomy(
  skeletonScene: THREE.Object3D,
  model: THREE.Object3D,
  bones: Record<string, THREE.Bone>,
  rest: Record<string, THREE.Quaternion>,
): Anatomy {
  const M: Record<string, THREE.Mesh> = {};
  skeletonScene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) M[o.name] = o as THREE.Mesh;
  });
  const saved: Record<string, THREE.Quaternion> = {};
  for (const n in rest) {
    saved[n] = bones[n].quaternion.clone();
    bones[n].quaternion.copy(rest[n]);
  }
  const savedPos = model.position.clone();
  model.position.set(0, 0, 0);
  model.updateMatrixWorld(true);
  const W = (n: string) => bones[n].getWorldPosition(new THREE.Vector3());

  const seg: Record<string, THREE.Matrix4> = {};
  const fL = ends(M["left-femur"], "y");
  const fR = ends(M["right-femur"], "y");
  const t1 = new THREE.Box3().setFromBufferAttribute(
    M["first-thoracic-vertebra-t1"].geometry.attributes.position as THREE.BufferAttribute,
  );
  const hipSk = fL.hi.clone().add(fR.hi).multiplyScalar(0.5);
  const neckSk = new THREE.Vector3((t1.min.x + t1.max.x) / 2, t1.max.y, (t1.min.z + t1.max.z) / 2);
  const hipAv = W("LeftUpLeg").add(W("RightUpLeg")).multiplyScalar(0.5);
  seg.torso = similarity(hipSk, neckSk, hipAv, W("Neck"));
  for (const [s, S] of [
    ["left", "Left"],
    ["right", "Right"],
  ] as const) {
    const fem = ends(M[`${s}-femur`], "y");
    const tib = ends(M[`${s}-tibia`], "y");
    const hum = ends(M[`${s}-humerus`], "y");
    const rad = ends(M[`${s}-radius`], "y");
    const toe = ends(M[`${s}-second-metatarsal-bone`], "z").hi;
    const tip = ends(M[`${s}-middle-finger-distal-phalanx`], "y").lo;
    seg[S + "UpLeg"] = similarity(fem.hi, fem.lo, W(S + "UpLeg"), W(S + "Leg"));
    seg[S + "Leg"] = similarity(fem.lo.clone().lerp(tib.hi, 0.5), tib.lo, W(S + "Leg"), W(S + "Foot"));
    seg[S + "Foot"] = similarity(tib.lo, toe, W(S + "Foot"), W(S + "ToeBase"));
    seg[S + "Arm"] = similarity(hum.hi, hum.lo, W(S + "Arm"), W(S + "ForeArm"));
    seg[S + "ForeArm"] = similarity(hum.lo, rad.lo, W(S + "ForeArm"), W(S + "Hand"));
    const handTip = bones[S + "HandMiddle4"] ? S + "HandMiddle4" : S + "HandMiddle1";
    if (bones[handTip]) seg[S + "Hand"] = similarity(rad.lo, tip, W(S + "Hand"), W(handTip));
  }

  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const matFor = (reg: string | null) => {
    const k = reg ?? "none";
    let m = mats.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: IVORY.clone(), roughness: 0.55, metalness: 0, transparent: true, opacity: 0 });
      mats.set(k, m);
    }
    return m;
  };
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  for (const name in M) {
    const parentName = anatParent(name);
    const parent = bones[parentName];
    if (!parent) continue;
    const xf = seg[parentName] ?? seg.torso;
    const mesh = new THREE.Mesh(M[name].geometry, matFor(anatRegion(name)));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(inv.copy(parent.matrixWorld).invert().multiply(xf));
    mesh.visible = false;
    mesh.renderOrder = -1; // 몸보다 먼저 그려야 투명한 피부 너머로 보인다
    mesh.frustumCulled = false;
    parent.add(mesh);
    meshes.push(mesh);
  }
  for (const n in rest) bones[n].quaternion.copy(saved[n]);
  model.position.copy(savedPos);
  model.updateMatrixWorld(true);
  return { meshes, mats };
}

/** 주의 이상인 부위의 뼈만 보이게 한다. 상아색 → 주황 → 빨강, 발광 추가 */
export function updateAnatomy(anat: Anatomy, risk: Risk, on: boolean): void {
  const rc = new THREE.Color();
  for (const [k, m] of anat.mats) {
    const t = regionRisk(k, risk);
    const c = riskRGB(t);
    rc.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    m.opacity = clamp01((t - SHOW_FROM) / (FULL_AT - SHOW_FROM)) * 0.92;
    m.color.copy(IVORY).lerp(rc, 0.7);
    m.emissive.copy(rc).multiplyScalar(0.55);
  }
  for (const mesh of anat.meshes) mesh.visible = on && (mesh.material as THREE.MeshStandardMaterial).opacity > 0.02;
}
