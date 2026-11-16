import { Vector3 } from "three";
import type { PostureId } from "@/api/live/types";

/**
 * 아바타 자세. 몸통과 다리는 디자인 시안(이슈 #29)의 값을 옮겼다.
 * 각 자세는 골반 위치와 뼈마다 겨눌 월드 방향을 정한다. 정하지 않은 뼈는 기준 자세(P0)를 따른다.
 * 팔은 방향을 적지 않는다. 손을 허벅지의 어디에 올릴지만 적고, 팔 각도는 armIk.ts가 손 위치에서 구한다.
 * 좌표: x 앉은 사람의 왼쪽(+), y 위(+), z 앞(+). 미터 단위.
 */

/** 의자 치수(미터). top은 좌판 윗면 높이 */
export const SEAT = { top: 0.47, w: 0.48, d: 0.46, t: 0.05 } as const;

export type Side = "Left" | "Right";
export const SIDES: readonly Side[] = ["Left", "Right"];

/** 손(손목)을 올릴 허벅지 위의 자리 */
export interface HandRest {
  /** 허벅지를 따라 간 위치. 엉덩관절 0, 무릎 1 */
  along: number;
  /** 허벅지 둘레에서의 위치(도). 윗면 0, 바깥쪽 +, 안쪽 − */
  around: number;
}

export interface Pose {
  hips: [number, number, number];
  dirs: Record<string, Vector3>;
  hands: Record<Side, HandRest>;
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z).normalize();

/** 손 자리의 기본값: 허벅지 가운데쯤, 윗면에서 조금 안쪽 */
const HAND: HandRest = { along: 0.44, around: -6 };

const P0: Pose = {
  hips: [0, SEAT.top + 0.135, -0.075],
  dirs: {
    Hips: v(0, 1, 0.05),
    Spine: v(0, 1, 0),
    Spine1: v(0, 1, -0.02),
    Spine2: v(0, 1, 0),
    Neck: v(0, 1, 0.08),
    Head: v(0, 1, 0.05),
    LeftUpLeg: v(0.03, -0.04, 1),
    RightUpLeg: v(-0.03, -0.04, 1),
    LeftLeg: v(0.01, -1, 0.06),
    RightLeg: v(-0.01, -1, 0.06),
    LeftFoot: v(0, -0.62, 0.78),
    RightFoot: v(0, -0.62, 0.78),
  },
  hands: { Left: HAND, Right: HAND },
};

function pose(
  over: Record<string, Vector3>,
  hipsDelta: [number, number, number] = [0, 0, 0],
  hands: Partial<Record<Side, HandRest>> = {},
): Pose {
  return {
    hips: [P0.hips[0] + hipsDelta[0], P0.hips[1] + hipsDelta[1], P0.hips[2] + hipsDelta[2]],
    dirs: { ...P0.dirs, ...over },
    hands: { ...P0.hands, ...hands },
  };
}

/** 좌우를 바꾼 자세(P3 → P4) */
function mirror(p: Pose): Pose {
  const dirs: Record<string, Vector3> = {};
  for (const [name, d] of Object.entries(p.dirs)) {
    const m = name.startsWith("Left")
      ? `Right${name.slice(4)}`
      : name.startsWith("Right")
        ? `Left${name.slice(5)}`
        : name;
    dirs[m] = new Vector3(-d.x, d.y, d.z);
  }
  return { hips: [-p.hips[0], p.hips[1], p.hips[2]], dirs, hands: { Left: p.hands.Right, Right: p.hands.Left } };
}

const P3 = pose(
  {
    Hips: v(0.1, 1, 0.05),
    Spine: v(0.22, 1, 0),
    Spine1: v(0.28, 1, 0),
    Spine2: v(0.3, 1, 0),
    Neck: v(0.18, 1, 0.08),
    Head: v(0.08, 1, 0.05),
  },
  [0.015, 0, 0],
);

export const POSES: Record<PostureId, Pose> = {
  P0,
  P1: pose(
    {
      Hips: v(0, 1, 0.3),
      Spine: v(0, 1, 0.5),
      Spine1: v(0, 1, 0.55),
      Spine2: v(0, 1, 0.55),
      Neck: v(0, 1, 0.55),
      Head: v(0, 1, 0.2),
    },
    [0, 0, 0.02],
  ),
  P2: pose(
    {
      Hips: v(0, 1, -0.18),
      Spine: v(0, 1, -0.3),
      Spine1: v(0, 1, -0.35),
      Spine2: v(0, 1, -0.35),
      Neck: v(0, 1, -0.05),
      Head: v(0, 1, 0.12),
    },
    [0, 0, -0.01],
  ),
  P3,
  P4: mirror(P3),
  P5: pose(
    {
      Hips: v(0, 1, -0.5),
      Spine: v(0, 1, -0.25),
      Spine1: v(0, 1, 0.15),
      Spine2: v(0, 1, 0.45),
      Neck: v(0, 1, 0.85),
      Head: v(0, 1, 0.45),
      LeftUpLeg: v(0.03, -0.12, 1),
      RightUpLeg: v(-0.03, -0.12, 1),
      LeftLeg: v(0.01, -1, 0.25),
      RightLeg: v(-0.01, -1, 0.25),
    },
    [0, -0.025, 0.07],
  ),
};

/**
 * 다리 꼬기. 자세(P0~P5)와 따로 고르고, 어느 자세 위에든 다리만 덮어쓴다.
 * 서버 자세 목록(PostureId)에는 없다. 센서로 알아내려면 라벨을 붙인 압력 데이터와 분류가 먼저 있어야 한다.
 * - right: 오른 다리를 왼 무릎 위에 올린다. left는 그 거울상이다.
 */
export type LegCross = "none" | "right" | "left";
export const LEG_CROSSES: readonly LegCross[] = ["none", "right", "left"];

const CROSS_RIGHT: Record<string, Vector3> = {
  // 위 다리: 허벅지를 왼쪽 위로 들어 왼 무릎에 걸치고, 정강이는 그 바깥으로 늘어뜨린다
  RightUpLeg: v(0.3, 0.24, 1),
  RightLeg: v(0.08, -1, 0.1),
  RightFoot: v(0.04, -0.5, 0.86),
  // 아래 다리: 위 다리를 받치도록 조금 안쪽으로 모은다
  LeftUpLeg: v(0.0, -0.04, 1),
  LeftLeg: v(0.0, -1, 0.04),
};
/** 위 다리 쪽 손은 위 허벅지 무릎 가까이, 반대 손은 아래 허벅지 엉덩이 가까이에 둔다 */
const CROSS_RIGHT_HANDS: Record<Side, HandRest> = {
  Right: { along: 0.55, around: -4 },
  Left: { along: 0.3, around: -10 },
};

/**
 * 다리를 꼬고 풀 때 거치는 자세: 위 다리 무릎을 높이 들고 정강이를 앞으로 내밀어, 발이 아래 무릎 위를 넘어가게 한다.
 * 꼰 자세와 안 꼰 자세 사이를 곧장 섞으면 다리가 다른 다리를 뚫고 지나간다(#76).
 */
const LIFT_RIGHT: Record<string, Vector3> = {
  RightUpLeg: v(0.14, 0.5, 1),
  RightLeg: v(0.04, -1, 0.55),
  RightFoot: v(0.02, -0.4, 0.9),
};

/** 다리 꼬기 전환에 쓰는 다리 모양. lift-*는 무릎을 든 중간 자세다 */
export type LegShape = LegCross | "lift-right" | "lift-left";
export const LEG_SHAPES: readonly LegShape[] = ["none", "right", "left", "lift-right", "lift-left"];

/** from에서 to로 바꿀 때 거치는 다리 모양(처음 모양은 빼고). 꼰 다리를 바꿀 때는 풀었다가 다시 꼰다 */
export function legPath(from: LegCross, to: LegCross): LegShape[] {
  if (from === to) return [to];
  const lift = (c: LegCross): LegShape => (c === "right" ? "lift-right" : "lift-left");
  if (from === "none") return [lift(to), to];
  if (to === "none") return [lift(from), "none"];
  return [lift(from), "none", lift(to), to];
}

/** 자세 p에 다리 꼬기를 덮어쓴 자세 */
export function withLegCross(p: Pose, cross: LegShape): Pose {
  if (cross === "none") return p;
  const lifted = cross === "lift-right" || cross === "lift-left";
  const right: Pose = {
    hips: [p.hips[0] - 0.006, p.hips[1] + 0.004, p.hips[2]],
    dirs: { ...p.dirs, ...CROSS_RIGHT, ...(lifted ? LIFT_RIGHT : {}) },
    hands: CROSS_RIGHT_HANDS,
  };
  if (cross === "right" || cross === "lift-right") return right;
  // 왼 다리를 올릴 때는 다리와 손만 거울상으로 바꾸고 몸통은 원래 자세를 그대로 둔다
  const m = mirror(right);
  const legs = Object.fromEntries(Object.entries(m.dirs).filter(([n]) => /(UpLeg|Leg|Foot)$/.test(n)));
  return { hips: [p.hips[0] + 0.006, p.hips[1] + 0.004, p.hips[2]], dirs: { ...p.dirs, ...legs }, hands: m.hands };
}

/** 뼈와 그 뼈가 가리킬 자식 뼈. 부모부터 차례로 겨눈다 */
export const CHAIN: ReadonlyArray<readonly [string, string]> = [
  ["Hips", "Spine"],
  ["Spine", "Spine1"],
  ["Spine1", "Spine2"],
  ["Spine2", "Neck"],
  ["Neck", "Head"],
  ["Head", "HeadTop_End"],
  ["LeftUpLeg", "LeftLeg"],
  ["LeftLeg", "LeftFoot"],
  ["LeftFoot", "LeftToeBase"],
  ["RightUpLeg", "RightLeg"],
  ["RightLeg", "RightFoot"],
  ["RightFoot", "RightToeBase"],
];
