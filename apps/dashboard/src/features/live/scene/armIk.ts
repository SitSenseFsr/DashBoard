import * as THREE from "three";
import { radiusAt, type Capsule } from "./handContact";
import { SIDES, type HandRest, type Side } from "./poses";

/**
 * 손을 허벅지 위 정한 자리에 올리고, 그 손 위치에서 어깨와 팔꿈치 각도를 거꾸로 구한다(2관절 IK).
 *
 * - 팔꿈치: 어깨에서 손목까지의 거리로 굽힘 각도를 정하고, 바깥·뒤쪽으로 보낸다
 * - 위팔: 팔꿈치가 접히는 축(경첩)이 실제로 굽는 방향과 맞도록 비튼다
 * - 아래팔·손목: 손바닥이 허벅지 면을 향하게 돌린다. 한 관절이 꼬여 보이지 않게 회전을 둘이 나눠 맡는다
 * - 손가락: 마디를 조금 굽히고, 손끝이 허벅지에 닿는 각도로 뿌리 마디를 맞춘다
 *
 * 뼈가 기준 자세(T 포즈)일 때 만든다. 기준 자세의 팔 방향과 손바닥 방향을 그때 한 번 잰다.
 */

const FINGERS = ["Index", "Middle", "Ring", "Pinky"] as const;
/** 손가락 둘째·셋째 마디가 굽는 각도(도). 새끼손가락 쪽이 더 굽는다 */
const CURL: Record<(typeof FINGERS)[number], readonly [number, number]> = {
  Index: [8, 6],
  Middle: [9, 6],
  Ring: [10, 7],
  Pinky: [12, 8],
};
/** 손가락 뿌리 마디가 움직이는 범위(rad). 손끝이 허벅지에 닿는 각도를 이 안에서 찾는다. 음수는 손등 쪽으로 젖힘 */
const KNUCKLE_MIN = THREE.MathUtils.degToRad(-25);
const KNUCKLE_MAX = THREE.MathUtils.degToRad(35);
/** 손끝이 허벅지에 닿지 않을 때 쓰는 뿌리 마디 각도(rad) */
const KNUCKLE_FREE = THREE.MathUtils.degToRad(12);
/** 손끝 관절 중심이 허벅지 표면에서 뜨는 높이(m) */
const TIP_LIFT = 0.011;
/**
 * 엄지를 손등 쪽으로 드는 각도와 나머지 손가락 쪽으로 붙이는 각도(도).
 * 기준 자세의 엄지는 손바닥 아래로 25°쯤 처지고 옆으로 벌어져 있어, 그대로 두면 허벅지에 박히고 반대쪽 다리에 닿는다
 */
const THUMB_LIFT = 22;
const THUMB_TUCK = 10;
/** 엄지 둘째·셋째 마디가 굽는 각도(도) */
const THUMB_CURL = [8, 10] as const;
/** 손을 손가락 방향 둘레로 돌려 엄지 쪽을 드는 각도(도). 힘을 뺀 손은 새끼손가락 쪽이 먼저 닿는다 */
const HAND_ROLL = 10;
/** 손목 관절 중심이 허벅지 표면에서 뜨는 높이(m). 아바타 손바닥 밑동의 두께 */
const WRIST_LIFT = 0.033;
/** 손가락 뿌리 관절 중심이 허벅지 표면에서 뜨는 높이(m). 손가락 뿌리 쪽 손바닥의 두께 */
const KNUCKLE_LIFT = 0.017;
/** 손가락이 가리키는 쪽: 아래팔이 뻗은 쪽(0)과 허벅지가 뻗은 쪽(1) 사이 */
const FINGER_ALONG_THIGH = 0.5;
/** 손바닥을 돌리는 회전 가운데 아래팔 뼈가 맡는 몫. 나머지는 손목 뼈가 맡는다 */
const FOREARM_TWIST_SHARE = 0.5;
/** 팔꿈치를 보낼 쪽(왼팔 기준, 오른팔은 좌우를 뒤집는다): 바깥·아래·뒤 */
const ELBOW_HINT = new THREE.Vector3(0.5, -0.5, -0.7).normalize();
/** 팔을 이 비율 넘게 펴지 않는다. 다 펴면 팔꿈치가 꺾이는 방향이 흔들린다 */
const MAX_REACH = 0.995;

const FORWARD = new THREE.Vector3(0, 0, 1);

interface Arm {
  arm: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  upper: number;
  lower: number;
  /** 손목에서 가운뎃손가락 뿌리까지의 길이(m) */
  palm: number;
  /** (기준 자세 좌표계)⁻¹ · 기준 자세 월드 회전. 목표 좌표계를 앞에 곱하면 목표 월드 회전이 된다 */
  armPre: THREE.Quaternion;
  forePre: THREE.Quaternion;
  handPre: THREE.Quaternion;
  foreFrameInv: THREE.Quaternion;
  handFrameInv: THREE.Quaternion;
  /** 늘 같은 각도로 굽히는 마디(손가락 둘째·셋째 마디, 엄지 뿌리)와 그 마디의 회전 */
  curls: Array<{ bone: THREE.Bone; bent: THREE.Quaternion }>;
  /** 손끝이 허벅지에 닿도록 각도를 찾는 손가락 뿌리 마디 */
  knuckles: Knuckle[];
}

interface Knuckle {
  bone: THREE.Bone;
  tip: THREE.Bone;
  rest: THREE.Quaternion;
  /** 손바닥 쪽으로 굽는 축(손 뼈 좌표). 손이 어떻게 놓여도 같은 축으로 굽는다 */
  axis: THREE.Vector3;
}

export interface ArmIk {
  /** 지금 몸통·다리 자세에서 양손을 hands가 말하는 허벅지 자리에 올린다 */
  solve(hands: Record<Side, HandRest>, thighs: Record<Side, Capsule>): void;
}

const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
/** x축이 x이고 y축이 yHint에 가장 가까운 직교 좌표계의 회전 */
function frame(x: THREE.Vector3, yHint: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _x.copy(x).normalize();
  _y.copy(yHint).addScaledVector(_x, -yHint.dot(_x)).normalize();
  _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

const wp = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
const wq = (b: THREE.Object3D) => b.getWorldQuaternion(new THREE.Quaternion());

/**
 * @param bones "mixamorig" 접두어를 뗀 이름으로 찾는 뼈 목록. 모두 기준 자세(T 포즈)여야 한다
 */
export function createArmIk(bones: Record<string, THREE.Bone>): ArmIk | null {
  if (!bones.Hips) return null;
  bones.Hips.updateWorldMatrix(true, true);
  const arms = {} as Record<Side, Arm>;
  for (const s of SIDES) {
    const arm = bones[`${s}Arm`];
    const fore = bones[`${s}ForeArm`];
    const hand = bones[`${s}Hand`];
    const mid = bones[`${s}HandMiddle1`];
    const index = bones[`${s}HandIndex1`];
    const pinky = bones[`${s}HandPinky1`];
    if (!arm || !fore || !hand || !mid || !index || !pinky || !arm.parent) return null;
    const pArm = wp(arm);
    const pFore = wp(fore);
    const pHand = wp(hand);
    const armDir = pFore.clone().sub(pArm);
    const foreDir = pHand.clone().sub(pFore);
    const fingerDir = wp(mid).sub(pHand);
    const palmLen = fingerDir.length();
    fingerDir.normalize();
    // 손바닥이 향하는 쪽. 기준 자세에서는 손바닥이 아래를 본다
    const palm = new THREE.Vector3().crossVectors(wp(index).sub(pHand), wp(pinky).sub(pHand)).normalize();
    if (palm.y > 0) palm.negate();
    const upper = armDir.length();
    const lower = foreDir.length();
    armDir.normalize();
    foreDir.normalize();
    // 기준 자세에서 팔꿈치는 앞(+z)으로 접힌다. 접히는 축은 팔 방향 × 앞
    const q = new THREE.Quaternion();
    const armPre = frame(armDir, _y.crossVectors(armDir, FORWARD).clone(), q).clone().invert().multiply(wq(arm));
    const foreFrameInv = frame(foreDir, _y.crossVectors(foreDir, FORWARD).clone(), q).clone().invert();
    const handFrameInv = frame(fingerDir, palm, q).clone().invert();

    // 마디를 world 축 둘레로 굽힐 때의 축을 부모 뼈 좌표로 옮긴다. 부모가 어떻게 움직여도 같은 축으로 굽는다
    const localAxis = (bone: THREE.Bone, worldAxis: THREE.Vector3) =>
      worldAxis.normalize().applyQuaternion(wq(bone.parent!).invert());
    const curlAxis = (bone: THREE.Bone, next: THREE.Bone) =>
      localAxis(bone, new THREE.Vector3().crossVectors(wp(next).sub(wp(bone)), palm));
    const turn = (axis: THREE.Vector3, deg: number) =>
      new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg));
    const bent = (bone: THREE.Bone, axis: THREE.Vector3, deg: number) => ({
      bone,
      bent: turn(axis, deg).multiply(bone.quaternion),
    });
    const curls: Arm["curls"] = [];
    const knuckles: Knuckle[] = [];
    for (const f of FINGERS) {
      const j = [1, 2, 3, 4].map((k) => bones[`${s}Hand${f}${k}`]);
      if (j.some((b) => !b)) continue;
      knuckles.push({ bone: j[0], tip: j[3], rest: j[0].quaternion.clone(), axis: curlAxis(j[0], j[1]) });
      curls.push(bent(j[1], curlAxis(j[1], j[2]), CURL[f][0]), bent(j[2], curlAxis(j[2], j[3]), CURL[f][1]));
    }
    const thumb = bones[`${s}HandThumb1`];
    const thumbNext = bones[`${s}HandThumb2`];
    const thumbMid = bones[`${s}HandThumb3`];
    const thumbTip = bones[`${s}HandThumb4`];
    if (thumb && thumbNext && thumbMid && thumbTip) {
      curls.push(
        bent(thumbNext, curlAxis(thumbNext, thumbMid), THUMB_CURL[0]),
        bent(thumbMid, curlAxis(thumbMid, thumbTip), THUMB_CURL[1]),
      );
      const thumbDir = wp(thumbNext).sub(wp(thumb));
      const lift = localAxis(thumb, new THREE.Vector3().crossVectors(palm, thumbDir));
      const toFingers = new THREE.Vector3().crossVectors(thumbDir, fingerDir).dot(palm) > 0 ? 1 : -1;
      const tuck = localAxis(thumb, palm.clone().multiplyScalar(toFingers));
      curls.push({ bone: thumb, bent: turn(tuck, THUMB_TUCK).multiply(turn(lift, THUMB_LIFT)).multiply(thumb.quaternion) });
    }
    arms[s] = {
      arm,
      fore,
      hand,
      upper,
      lower,
      palm: palmLen,
      armPre,
      forePre: foreFrameInv.clone().multiply(wq(fore)),
      handPre: handFrameInv.clone().multiply(wq(hand)),
      foreFrameInv,
      handFrameInv,
      curls,
      knuckles,
    };
  }

  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const S = new THREE.Vector3();
  const W = new THREE.Vector3();
  const E = new THREE.Vector3();
  const N = new THREE.Vector3();
  const K = new THREE.Vector3();
  const C = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const up = new THREE.Vector3();
  const out = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const u = new THREE.Vector3();
  const f = new THREE.Vector3();
  const g = new THREE.Vector3();
  const gk = new THREE.Vector3();
  const palm = new THREE.Vector3();
  const armW = new THREE.Quaternion();
  const foreW = new THREE.Quaternion();
  const handW = new THREE.Quaternion();
  const foreFrame = new THREE.Quaternion();
  const handFrame = new THREE.Quaternion();
  const rel = new THREE.Quaternion();
  const twist = new THREE.Quaternion();
  const parentW = new THREE.Quaternion();
  const J = new THREE.Vector3();
  const T = new THREE.Vector3();
  const P = new THREE.Vector3();
  const curlAxis = new THREE.Vector3();

  /** 점 P가 허벅지 표면에서 떨어진 거리(m). 안으로 들어가면 음수 */
  const gap = (thigh: Capsule, len: number) => {
    const t = Math.max(0, Math.min(1, C.copy(P).sub(A).dot(axis) / len));
    return C.copy(A).addScaledVector(axis, t * len).distanceTo(P) - radiusAt(thigh, t);
  };

  const solveSide = (s: Side, target: HandRest, thigh: Capsule) => {
    const a = arms[s];
    const sign = s === "Left" ? 1 : -1;

    // 1. 허벅지 위 손목 자리와 그 자리의 바깥 방향(N)
    thigh.a.getWorldPosition(A);
    thigh.b.getWorldPosition(B);
    axis.copy(B).sub(A);
    const len = axis.length();
    axis.divideScalar(len);
    up.set(0, 1, 0).addScaledVector(axis, -axis.y).normalize();
    out.crossVectors(up, axis).multiplyScalar(sign);
    const around = THREE.MathUtils.degToRad(target.around);
    N.copy(up).multiplyScalar(Math.cos(around)).addScaledVector(out, Math.sin(around));
    W.copy(A)
      .addScaledVector(axis, len * target.along)
      .addScaledVector(N, radiusAt(thigh, target.along) + WRIST_LIFT);

    // 2. 어깨에서 손목까지의 거리로 팔꿈치 굽힘을 정한다. 닿지 않으면 닿는 데까지만 뻗는다
    a.arm.getWorldPosition(S);
    dir.copy(W).sub(S);
    const reach = dir.length();
    dir.divideScalar(reach);
    const d = Math.max(Math.abs(a.upper - a.lower) + 1e-3, Math.min(reach, (a.upper + a.lower) * MAX_REACH));
    W.copy(S).addScaledVector(dir, d);
    const along = (a.upper * a.upper - a.lower * a.lower + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(a.upper * a.upper - along * along, 0));
    pole.set(ELBOW_HINT.x * sign, ELBOW_HINT.y, ELBOW_HINT.z);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    E.copy(S).addScaledVector(dir, along).addScaledVector(pole, off);
    u.copy(E).sub(S).normalize();
    f.copy(W).sub(E).normalize();
    // 팔꿈치가 접히는 축. 위팔 × 아래팔과 같은 방향이다
    bend.crossVectors(pole, dir).normalize();

    // 3. 위팔: 뼈는 팔꿈치를 향하고, 경첩 축은 접히는 축과 맞춘다
    frame(u, bend, armW).multiply(a.armPre);
    a.arm.parent!.getWorldQuaternion(parentW);
    a.arm.quaternion.copy(parentW.invert()).multiply(armW);

    // 4. 손: 손가락은 아래팔과 허벅지 방향 사이를 가리킨다.
    //    손목 자리에서 그쪽으로 손바닥 길이만큼 간 허벅지 면에 손가락 뿌리를 얹어, 손바닥이 면을 따라 눕게 한다
    g.copy(f).addScaledVector(N, -f.dot(N)).normalize();
    gk.copy(axis).addScaledVector(N, -axis.dot(N)).normalize();
    g.lerp(gk, FINGER_ALONG_THIGH).normalize();
    K.copy(W).addScaledVector(g, a.palm).sub(A);
    const tk = K.dot(axis) / len;
    C.copy(A).addScaledVector(axis, tk * len);
    K.add(A).sub(C).normalize();
    palm.copy(N).add(K).negate();
    K.multiplyScalar(radiusAt(thigh, tk) + KNUCKLE_LIFT).add(C);
    g.copy(K).sub(W).normalize();
    palm.applyAxisAngle(g, -sign * THREE.MathUtils.degToRad(HAND_ROLL));
    frame(g, palm, handFrame);
    handW.copy(handFrame).multiply(a.handPre);

    // 5. 아래팔: 손목을 향한다. 손바닥을 돌리는 회전(아래팔 축 둘레)의 일부를 맡는다
    frame(f, bend, foreFrame);
    rel.copy(handFrame).multiply(a.handFrameInv).multiply(foreW.copy(foreFrame).multiply(a.foreFrameInv).invert());
    let angle = 2 * Math.atan2(rel.x * f.x + rel.y * f.y + rel.z * f.z, rel.w);
    if (angle > Math.PI) angle -= 2 * Math.PI;
    if (angle < -Math.PI) angle += 2 * Math.PI;
    twist.setFromAxisAngle(f, angle * FOREARM_TWIST_SHARE);
    foreW.copy(twist).multiply(foreFrame).multiply(a.forePre);
    a.fore.quaternion.copy(armW.invert()).multiply(foreW);
    a.hand.quaternion.copy(parentW.copy(foreW).invert()).multiply(handW);

    // 6. 손가락: 둘째·셋째 마디는 정해진 만큼 굽히고, 뿌리 마디는 손끝이 허벅지에 닿는 각도를 찾는다
    for (const c of a.curls) c.bone.quaternion.copy(c.bent);
    // 뿌리 마디는 기준 각도에서 다시 찾는다. 앞 프레임 각도가 남아 있으면 그만큼 더 굽어 손끝이 허벅지에 묻힌다
    for (const kn of a.knuckles) kn.bone.quaternion.copy(kn.rest);
    a.arm.updateWorldMatrix(false, true);
    for (const kn of a.knuckles) {
      kn.bone.getWorldPosition(J);
      kn.tip.getWorldPosition(T).sub(J);
      curlAxis.copy(kn.axis).applyQuaternion(handW);
      const tipGap = (angle: number) => {
        P.copy(T).applyAxisAngle(curlAxis, angle).add(J);
        return gap(thigh, len) - TIP_LIFT;
      };
      let lo = KNUCKLE_MIN;
      let hi = KNUCKLE_MAX;
      let angle = KNUCKLE_FREE;
      if (tipGap(lo) <= 0) angle = lo;
      else if (tipGap(hi) <= 0) {
        for (let i = 0; i < 10; i++) {
          angle = (lo + hi) / 2;
          if (tipGap(angle) > 0) lo = angle;
          else hi = angle;
        }
      }
      kn.bone.quaternion.setFromAxisAngle(kn.axis, angle).multiply(kn.rest);
    }
    a.arm.updateWorldMatrix(false, true);
  };

  return {
    solve(hands, thighs) {
      for (const s of SIDES) solveSide(s, hands[s], thighs[s]);
    },
  };
}
