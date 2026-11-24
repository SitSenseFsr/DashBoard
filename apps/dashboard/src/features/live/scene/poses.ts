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
 * 다리 꼬기. 자세(P0~P5)와 따로 다리 뼈에만 섞는다(SeatScene의 legCross).
 * R: 오른다리를 왼다리 위로 올린다. 오른쪽 허벅지가 왼쪽 무릎 쪽으로 비스듬히 올라가고 정강이는 그 위에서 내려온다.
 * L: R을 좌우로 바꾼 것.
 *
 * 손 자리도 바꾼다. 아래 다리 허벅지의 가운데는 위로 올린 다리에 덮여, 그대로 두면 손이 다리 속에 묻히고
 * 관통 보정이 매 프레임 팔을 다른 쪽으로 꺼내며 팔이 떨린다. 위 다리 쪽 손은 올린 허벅지 위에,
 * 아래 다리 쪽 손은 덮이지 않는 엉덩이 쪽 바깥에 올린다.
 */
const CROSS_R = pose(
  {
    RightUpLeg: v(0.3, 0.26, 1),
    RightLeg: v(0.06, -1, 0.32),
    RightFoot: v(0, -0.5, 0.86),
    LeftUpLeg: v(0.05, -0.04, 1),
    LeftLeg: v(0.02, -1, 0.06),
  },
  [0, 0, 0],
  { Right: { along: 0.5, around: 0 }, Left: { along: 0.22, around: 60 } },
);

export const CROSS_POSES = { R: CROSS_R, L: mirror(CROSS_R) } as const;

/** 다리 꼬기를 섞는 뼈 */
export const LEG_BONES: ReadonlySet<string> = new Set(
  SIDES.flatMap((s) => [`${s}UpLeg`, `${s}Leg`, `${s}Foot`, `${s}ToeBase`]),
);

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
