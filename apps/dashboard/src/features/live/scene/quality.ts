import { createStoredChoice } from "@/lib/storedChoice";

export const QUALITY_MODES = [
  { value: "auto", label: "자동" },
  { value: "high", label: "고화질" },
  { value: "light", label: "가볍게" },
] as const;
export type SceneQuality = (typeof QUALITY_MODES)[number]["value"];

/** 3D 착석 뷰 화질. 브라우저에 저장한다. 고르는 곳은 개발자 도구, 쓰는 곳은 SeatScene이다 */
export const useSceneQuality = createStoredChoice<SceneQuality>("sitsense.sceneQuality", ["auto", "high", "light"], "auto");

/** 아바타 앞의 책상을 보일지. 개발자 도구에서 고르고 브라우저에 저장한다 */
export const DESK_MODES = [
  { value: "on", label: "보이기" },
  { value: "off", label: "숨기기" },
] as const;
export const useDesk = createStoredChoice<"on" | "off">("sitsense.desk", ["on", "off"], "on");

/**
 * 실시간 모드에서 아바타가 따르는 것. "pressure"는 압력 패턴을 섞은 자세, "posture"는 서버가 확정한 자세다.
 * "auto"(기본)는 서버가 학습 모델로 판단할 때만 그 자세를 따르고, 규칙으로 판단하거나 판단이 없으면 압력 패턴을 쓴다.
 * 고르는 곳은 개발자 도구
 */
export const AVATAR_SOURCES = [
  { value: "auto", label: "자동" },
  { value: "pressure", label: "압력 패턴" },
  { value: "posture", label: "판단한 자세" },
] as const;
export type AvatarSource = (typeof AVATAR_SOURCES)[number]["value"];
export const useAvatarSource = createStoredChoice<AvatarSource>("sitsense.avatarSource", ["auto", "pressure", "posture"], "auto");

/** 지금 아바타가 서버가 확정한 자세를 따라야 하는지 */
export function followsPosture(source: AvatarSource, modelKind: "rules" | "sklearn" | undefined): boolean {
  return source === "posture" || (source === "auto" && modelKind === "sklearn");
}

/** 기준 자세 잔상(파란 반투명 인형)을 켤지. 3D 착석 뷰 위쪽 버튼으로 바꾸고 브라우저에 저장한다 */
export const useBaselineGhost = createStoredChoice<"on" | "off">("sitsense.baselineGhost", ["on", "off"], "off");

/** 아바타 색. 3D 착석 뷰 위쪽 팔레트 버튼으로 고르고 브라우저에 저장한다 */
export const AVATAR_COLORS = [
  { value: "silver", label: "실버", hex: 0xd3d8de },
  { value: "white", label: "화이트", hex: 0xf2f1ec },
  { value: "graphite", label: "그라파이트", hex: 0x60666f },
  { value: "sand", label: "샌드", hex: 0xd9c4a4 },
  { value: "mint", label: "민트", hex: 0x9ed9c6 },
  { value: "coral", label: "코랄", hex: 0xf0a28e },
  { value: "lavender", label: "라벤더", hex: 0xbcaee8 },
  // 기준 자세 잔상(하늘색)과 헷갈리지 않게 진한 파랑으로 둔다
  { value: "blue", label: "블루", hex: 0x4f78d8 },
] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number]["value"];
export const useAvatarColor = createStoredChoice<AvatarColor>(
  "sitsense.avatarColor",
  AVATAR_COLORS.map((c) => c.value),
  "silver",
);
