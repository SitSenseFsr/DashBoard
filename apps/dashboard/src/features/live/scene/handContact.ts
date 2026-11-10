import * as THREE from "three";
import { SEAT, SIDES, type Side } from "./poses";

/**
 * 손이 다리나 좌판을 뚫고 들어가지 않게 팔을 들어 올린다.
 *
 * - 다리는 뼈를 따라가는 캡슐(굵기는 아바타 메시에서 한 번 잰다), 좌판은 상자로 본다
 * - 손목·손바닥·손가락 마디·팔뚝을 작은 공으로 보고, 가장 깊이 들어간 공이 표면 밖으로 나올 때까지
 *   팔꿈치(안 되면 어깨)를 조금씩 돌린다
 * - 물리 엔진이 아니다. 자세를 미리 계산할 때와, 자세가 바뀌는 동안 매 프레임 부르는 가벼운 보정이다
 */

const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;

/** 표면에서 이만큼 떨어지면 닿은 것으로 본다(m) */
const SKIN = 0.002;
const MAX_ITER = 24;

export interface Capsule {
  a: THREE.Bone;
  b: THREE.Bone;
  /** a 쪽 굵기와 b 쪽 굵기(m) */
  ra: number;
  rb: number;
}

interface Probe {
  /** 공의 중심: from에서 to 쪽으로 t만큼 간 곳(to가 없으면 from) */
  from: THREE.Bone;
  to?: THREE.Bone;
  t: number;
  r: number;
}

/** 캡슐의 a에서 b 쪽으로 t(0~1)만큼 간 곳의 굵기(m) */
export const radiusAt = (c: Capsule, t: number) => c.ra + (c.rb - c.ra) * Math.max(0, Math.min(1, (t - 0.25) / 0.5));

export interface HandContact {
  /** 양쪽 허벅지 캡슐. 손을 올릴 자리를 잡을 때 쓴다 */
  thighs: Record<Side, Capsule>;
  /** 지금 뼈 자세에서 양손을 표면 밖으로 꺼낸다. 고친 팔이 있으면 true */
  resolve(): boolean;
  /** 지금 자세에서 가장 깊이 들어간 깊이(m). 0 이하면 닿지 않음 */
  depth(): number;
}

const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _piv = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _wq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();

const boneName = (b: THREE.Object3D) => b.name.replace("mixamorig", "").replace(":", "");

/** 뼈 a가 가장 크게 잡고 있는 정점들이 a→b 축에서 떨어진 거리로 굵기를 잰다(a 쪽 절반, b 쪽 절반의 85번째 백분위) */
function measure(model: THREE.Object3D, a: THREE.Bone, b: THREE.Bone, fallback: number): [number, number] {
  const near: number[] = [];
  const far: number[] = [];
  a.getWorldPosition(_a);
  b.getWorldPosition(_b);
  const ab = _b.clone().sub(_a);
  const len2 = ab.lengthSq();
  const target = boneName(a);
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const idx = mesh.geometry.getAttribute("skinIndex");
    const wgt = mesh.geometry.getAttribute("skinWeight");
    if (!idx || !wgt) return;
    const names = mesh.skeleton.bones.map(boneName);
    for (let i = 0; i < idx.count; i++) {
      const w = [wgt.getX(i), wgt.getY(i), wgt.getZ(i), wgt.getW(i)];
      const best = w.indexOf(Math.max(...w));
      if (names[[idx.getX(i), idx.getY(i), idx.getZ(i), idx.getW(i)][best]] !== target) continue;
      mesh.getVertexPosition(i, _p);
      _p.applyMatrix4(mesh.matrixWorld);
      const t = _c.copy(_p).sub(_a).dot(ab) / len2;
      if (t < 0.1 || t > 0.95) continue;
      const d = _c.copy(_a).addScaledVector(ab, t).distanceTo(_p);
      (t < 0.5 ? near : far).push(d);
    }
  });
  const pct = (xs: number[]) => (xs.length < 8 ? fallback : xs.sort((x, y) => x - y)[Math.floor(xs.length * 0.85)]);
  return [pct(near), pct(far)];
}

/**
 * @param model 기준 자세(P0)를 취한 아바타. 다리 굵기를 이 자세에서 잰다
 * @param bones "mixamorig" 접두어를 뗀 이름으로 찾는 뼈 목록
 */
export function createHandContact(model: THREE.Object3D, bones: Record<string, THREE.Bone>): HandContact | null {
  model.updateMatrixWorld(true);
  const capsules: Capsule[] = [];
  const thighs = {} as Record<Side, Capsule>;
  for (const s of SIDES) {
    const up = bones[`${s}UpLeg`];
    const leg = bones[`${s}Leg`];
    const foot = bones[`${s}Foot`];
    if (!up || !leg || !foot) return null;
    const [ra, rb] = measure(model, up, leg, 0.075);
    thighs[s] = { a: up, b: leg, ra, rb };
    capsules.push(thighs[s]);
    const [sa, sb] = measure(model, leg, foot, 0.05);
    capsules.push({ a: leg, b: foot, ra: sa, rb: sb });
  }

  const probes = {} as Record<Side, Probe[]>;
  for (const s of SIDES) {
    const fore = bones[`${s}ForeArm`];
    const hand = bones[`${s}Hand`];
    if (!bones[`${s}Arm`] || !fore || !hand) return null;
    const list: Probe[] = [
      { from: fore, to: hand, t: 0.55, r: 0.034 },
      { from: fore, to: hand, t: 0.8, r: 0.03 },
      { from: hand, t: 0, r: 0.026 },
    ];
    for (const f of FINGERS) {
      const j1 = bones[`${s}Hand${f}1`];
      if (!j1) continue;
      // 손바닥: 손목과 손가락 뿌리 사이
      if (f !== "Thumb") list.push({ from: hand, to: j1, t: 0.6, r: 0.017 });
      for (let k = 1; k <= 4; k++) {
        const j = bones[`${s}Hand${f}${k}`];
        if (j) list.push({ from: j, t: 0, r: f === "Thumb" ? 0.012 : 0.01 });
      }
    }
    probes[s] = list;
  }

  const hx = SEAT.w / 2;
  const hz = SEAT.d / 2;
  const yTop = SEAT.top;
  const yBot = SEAT.top - SEAT.t;

  /** 공 하나가 표면 안으로 들어간 깊이. 밀어낼 방향은 _n에 넣는다 */
  const probeDepth = (r: number, out: THREE.Vector3): number => {
    let worst = -Infinity;
    for (const c of capsules) {
      c.a.getWorldPosition(_a);
      c.b.getWorldPosition(_b);
      _b.sub(_a);
      const t = Math.max(0, Math.min(1, _c.copy(_p).sub(_a).dot(_b) / _b.lengthSq()));
      _c.copy(_a).addScaledVector(_b, t);
      const dist = _c.distanceTo(_p);
      const rad = radiusAt(c, t);
      const d = rad + r - dist;
      if (d > worst) {
        worst = d;
        if (dist > 1e-5) out.copy(_p).sub(_c).divideScalar(dist);
        else out.set(0, 1, 0);
      }
    }
    // 좌판 상자
    const dx = Math.abs(_p.x) - hx;
    const dz = Math.abs(_p.z) - hz;
    const dyTop = _p.y - yTop;
    const dyBot = yBot - _p.y;
    const dy = Math.max(dyTop, dyBot);
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
    const inside = Math.min(Math.max(dx, dy, dz), 0);
    const d = r - (outside + inside);
    if (d > worst) {
      worst = d;
      if (outside > 1e-5) {
        out.set(Math.max(dx, 0) * Math.sign(_p.x), dyTop > 0 ? dyTop : dyBot > 0 ? -dyBot : 0, Math.max(dz, 0) * Math.sign(_p.z)).normalize();
      } else if (dy >= dx && dy >= dz) out.set(0, dyTop >= dyBot ? 1 : -1, 0);
      else if (dx >= dz) out.set(Math.sign(_p.x) || 1, 0, 0);
      else out.set(0, 0, Math.sign(_p.z) || 1);
    }
    return worst;
  };

  const probePos = (pr: Probe, out: THREE.Vector3) => {
    pr.from.getWorldPosition(out);
    if (pr.to) out.lerp(pr.to.getWorldPosition(_c), pr.t);
    return out;
  };

  /** 한쪽 팔에서 가장 깊이 들어간 공을 찾는다. 위치는 _from, 방향은 _n */
  const deepest = (s: Side): number => {
    let worst = -Infinity;
    const n = new THREE.Vector3();
    for (const pr of probes[s]) {
      probePos(pr, _p);
      const d = probeDepth(pr.r, n);
      if (d > worst) {
        worst = d;
        _from.copy(_p);
        _n.copy(n);
      }
    }
    return worst;
  };

  /** 뼈를 자기 원점 기준으로 월드 회전 q만큼 돌린다 */
  const rotateWorld = (b: THREE.Bone, q: THREE.Quaternion) => {
    if (!b.parent) return;
    b.getWorldQuaternion(_wq);
    b.parent.getWorldQuaternion(_pq);
    b.quaternion.copy(_pq.invert().multiply(_q.copy(q).multiply(_wq)));
    b.updateWorldMatrix(false, true);
  };

  const rot = new THREE.Quaternion();
  const resolveSide = (s: Side): boolean => {
    const arm = bones[`${s}Arm`];
    const fore = bones[`${s}ForeArm`];
    arm.updateWorldMatrix(true, true);
    let changed = false;
    for (let i = 0; i < MAX_ITER; i++) {
      const d = deepest(s);
      if (d <= SKIN) break;
      // 팔꿈치를 돌려서 꺼내고, 반쯤 해도 안 되면 어깨를 돌린다
      const pivot = i < MAX_ITER / 2 ? fore : arm;
      pivot.getWorldPosition(_piv);
      _to.copy(_from).addScaledVector(_n, d - SKIN + 0.0005);
      _a.copy(_from).sub(_piv);
      _b.copy(_to).sub(_piv);
      if (_a.lengthSq() < 1e-6 || _b.lengthSq() < 1e-6) break;
      rot.setFromUnitVectors(_a.normalize(), _b.normalize());
      rotateWorld(pivot, rot);
      changed = true;
    }
    return changed;
  };

  return {
    thighs,
    resolve() {
      let changed = false;
      for (const s of SIDES) changed = resolveSide(s) || changed;
      return changed;
    },
    depth() {
      let worst = -Infinity;
      for (const s of SIDES) {
        bones[`${s}Arm`].updateWorldMatrix(true, true);
        worst = Math.max(worst, deepest(s));
      }
      return worst;
    },
  };
}
