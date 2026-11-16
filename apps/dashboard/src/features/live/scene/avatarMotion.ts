import type * as THREE from "three";
import type { PostureId } from "@/api/live/types";
import type { ArmIk } from "./armIk";
import type { HandContact } from "./handContact";
import { POSES, SIDES, type HandRest, type Side } from "./poses";

/**
 * 자세가 바뀌는 동안의 움직임(#54 2단계).
 *
 * - 몸통·다리·머리는 미리 계산한 자세 사이를 뼈 회전으로 섞는다.
 * - 팔은 섞지 않는다. 손 자리(허벅지 위 위치)를 섞고, 매 프레임 그 자리에서 팔 각도를 다시 구한다.
 *   관절 각도를 섞으면 손이 다리를 뚫고 지나가고, 관통 보정이 그것을 밀어내며 손이 튄다.
 * - 목과 머리는 몸통보다 조금 늦게 따라간다.
 * - 실시간(blend) 모드에서 목표를 따라가는 속도는 프레임 수가 아니라 시간으로 정한다.
 */

/**
 * 실시간 모드에서 목표 자세의 63%까지 따라가는 데 걸리는 시간(초).
 * 압력은 0.1초마다 새 값이 와서 목표가 자잘하게 흔들린다. 0.13초로는 그 흔들림이 몸에 그대로 보여 0.3초로 늦췄다(#72).
 */
export const FOLLOW_TAU = 0.3;
/** 목·머리가 따라가는 시간(초). 몸통보다 조금 느리다 */
export const FOLLOW_TAU_LAGGED = 0.45;
/** 손 자리가 따라가는 시간(초). 팔은 손 자리에서 매 프레임 다시 구하므로, 손 자리를 몸통보다 느리게 옮겨야 팔이 튀지 않는다 */
export const HAND_TAU = 0.6;
/** 다리 꼬기 전환에서 한 구간(예: 안 꼼 → 무릎 들기)에 걸리는 시간(ms). 꼬기 한 번은 두 구간이다 */
export const LEG_SEGMENT_MS = 600;
/** 다리 꼬기 전환이 덮어쓰는 뼈 */
export const isLegBone = (name: string) => /(UpLeg|Leg|Foot)$/.test(name);
/** 자세 하나로 전환할 때 목·머리가 늦게 출발하는 시간(ms) */
export const TWEEN_LAG_MS = 120;
/** 몸통보다 늦게 따라가는 뼈 */
export const LAGGED_BONES: ReadonlySet<string> = new Set(["Neck", "Head"]);

/** 프레임 사이 dt초 동안 목표 쪽으로 움직일 비율. 프레임 수와 상관없이 같은 시간에 같은 만큼 간다 */
export const followFactor = (dtSec: number, tau: number) => 1 - Math.exp(-Math.max(0, dtSec) / tau);

export type Hands = Record<Side, HandRest>;

export const copyHands = (h: Hands): Hands => ({ Left: { ...h.Left }, Right: { ...h.Right } });

/** a에서 b 쪽으로 k만큼 간 손 자리를 out에 넣는다 */
export function lerpHands(a: Hands, b: Hands, k: number, out: Hands): Hands {
  for (const s of SIDES) {
    out[s].along = a[s].along + (b[s].along - a[s].along) * k;
    out[s].around = a[s].around + (b[s].around - a[s].around) * k;
  }
  return out;
}

/** 자세별 가중치로 섞은 손 자리 */
export function blendHands(weights: Partial<Record<PostureId, number>>, out: Hands): Hands {
  let total = 0;
  for (const s of SIDES) out[s].along = out[s].around = 0;
  for (const [id, pose] of Object.entries(POSES) as Array<[PostureId, (typeof POSES)[PostureId]]>) {
    const w = weights[id] ?? 0;
    if (w <= 0) continue;
    total += w;
    for (const s of SIDES) {
      out[s].along += pose.hands[s].along * w;
      out[s].around += pose.hands[s].around * w;
    }
  }
  if (total <= 0) return copyInto(POSES.P0.hands, out);
  for (const s of SIDES) {
    out[s].along /= total;
    out[s].around /= total;
  }
  return out;
}

function copyInto(src: Hands, out: Hands): Hands {
  for (const s of SIDES) Object.assign(out[s], src[s]);
  return out;
}

/** 몸통·다리가 자리를 잡은 뒤 부른다. 손을 허벅지 위 자리에 올리고 팔 각도를 구한 다음, 남은 관통만 보정한다 */
export function placeArms(model: THREE.Object3D, arms: ArmIk | null, contact: HandContact | null, hands: Hands) {
  model.updateMatrixWorld(true);
  if (arms && contact) arms.solve(hands, contact.thighs);
  contact?.resolve();
}
