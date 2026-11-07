import { Vector3 } from "three";
import type { PostureId } from "@/api/live/types";

/**
 * 아바타 자세. 디자인 시안(이슈 #29)의 값을 옮겼다.
 * 각 자세는 골반 위치와 뼈마다 겨눌 월드 방향을 정한다. 정하지 않은 뼈는 기준 자세(P0)를 따른다.
 * 좌표: x 앉은 사람의 왼쪽(+), y 위(+), z 앞(+). 미터 단위.
 */

/** 의자 치수(미터). top은 좌판 윗면 높이 */
export const SEAT = { top: 0.47, w: 0.48, d: 0.46, t: 0.05 } as const;

export interface Pose {
  hips: [number, number, number];
  dirs: Record<string, Vector3>;
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z).normalize();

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
    LeftArm: v(0.05, -1, 0.26),
    RightArm: v(-0.05, -1, 0.26),
    LeftForeArm: v(-0.16, -0.36, 1),
    RightForeArm: v(0.16, -0.36, 1),
    LeftHand: v(-0.12, -0.5, 1),
    RightHand: v(0.12, -0.5, 1),
  },
};

function pose(over: Record<string, Vector3>, hipsDelta: [number, number, number] = [0, 0, 0]): Pose {
  return {
    hips: [P0.hips[0] + hipsDelta[0], P0.hips[1] + hipsDelta[1], P0.hips[2] + hipsDelta[2]],
    dirs: { ...P0.dirs, ...over },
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
  return { hips: [-p.hips[0], p.hips[1], p.hips[2]], dirs };
}

const P3 = pose(
  {
    Hips: v(0.1, 1, 0.05),
    Spine: v(0.22, 1, 0),
    Spine1: v(0.28, 1, 0),
    Spine2: v(0.3, 1, 0),
    Neck: v(0.18, 1, 0.08),
    Head: v(0.08, 1, 0.05),
    LeftArm: v(0.3, -1, 0.12),
    LeftForeArm: v(0.08, -1, 0.3),
    LeftHand: v(0.05, -1, 0.4),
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
      LeftArm: v(0.05, -1, 0.55),
      RightArm: v(-0.05, -1, 0.55),
      LeftForeArm: v(-0.12, -0.5, 1),
      RightForeArm: v(0.12, -0.5, 1),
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
      LeftArm: v(0.08, -1, 0.1),
      RightArm: v(-0.08, -1, 0.1),
      LeftForeArm: v(-0.12, -0.2, 1),
      RightForeArm: v(0.12, -0.2, 1),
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
      LeftArm: v(0.06, -1, 0.45),
      RightArm: v(-0.06, -1, 0.45),
      LeftForeArm: v(-0.15, -0.55, 1),
      RightForeArm: v(0.15, -0.55, 1),
    },
    [0, -0.025, 0.07],
  ),
};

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
  ["LeftArm", "LeftForeArm"],
  ["LeftForeArm", "LeftHand"],
  ["RightArm", "RightForeArm"],
  ["RightForeArm", "RightHand"],
  ["LeftHand", "LeftHandMiddle1"],
  ["RightHand", "RightHandMiddle1"],
];
