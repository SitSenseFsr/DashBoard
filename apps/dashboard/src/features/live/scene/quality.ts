import { createStoredChoice } from "@/lib/storedChoice";

export const QUALITY_MODES = [
  { value: "auto", label: "자동" },
  { value: "high", label: "고화질" },
  { value: "light", label: "가볍게" },
] as const;
export type SceneQuality = (typeof QUALITY_MODES)[number]["value"];

/** 3D 착석 뷰 화질. 브라우저에 저장한다. 고르는 곳은 개발자 도구, 쓰는 곳은 SeatScene이다 */
export const useSceneQuality = createStoredChoice<SceneQuality>("sitsense.sceneQuality", ["auto", "high", "light"], "auto");

/** 기준 자세 잔상(파란 반투명 인형)을 켤지. 3D 착석 뷰 위쪽 버튼으로 바꾸고 브라우저에 저장한다 */
export const useBaselineGhost = createStoredChoice<"on" | "off">("sitsense.baselineGhost", ["on", "off"], "off");
