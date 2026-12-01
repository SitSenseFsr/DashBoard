import { POSTURE_LABELS, type PostureId } from "@/api/live/types";

/**
 * 자세를 사용자가 알아듣는 말로 바꾼다(#71). 화면의 알림, 기록, 브라우저 알림이 같은 말을 쓴다.
 * - state: 지금 몸이 어떻게 됐는지("몸이 앞으로 숙여졌어요")
 * - noun: 문장 안에 넣는 이름("앞으로 숙인 자세"). 모두 "자세"로 끝나 뒤에 "로", "에서"를 붙인다
 * - tip: 해 볼 만한 동작. 습관 안내이고 교정이나 치료가 아니다
 * 코드(P0~P5)와 점수는 개발자 도구와 상세 기록에만 남긴다.
 */
export const POSTURE_WORDS: Record<PostureId, { state: string; noun: string; tip: string }> = {
  P0: { state: "바르게 앉아 있어요", noun: "바른 자세", tip: "지금처럼 앉아 있으면 돼요" },
  P1: { state: "몸이 앞으로 숙여졌어요", noun: "앞으로 숙인 자세", tip: "등을 펴고 엉덩이를 의자 안쪽으로 넣어 보세요" },
  P2: { state: "몸이 뒤로 많이 기댔어요", noun: "뒤로 기댄 자세", tip: "엉덩이를 등받이 쪽으로 당기고 허리를 세워 보세요" },
  P3: { state: "몸이 왼쪽으로 기울었어요", noun: "왼쪽으로 기운 자세", tip: "양쪽 엉덩이에 무게를 고르게 실어 보세요" },
  P4: { state: "몸이 오른쪽으로 기울었어요", noun: "오른쪽으로 기운 자세", tip: "양쪽 엉덩이에 무게를 고르게 실어 보세요" },
  P5: { state: "등이 둥글게 굽었어요", noun: "등이 굽은 자세", tip: "가슴을 펴고 허리를 등받이에 붙여 보세요" },
};

/**
 * 다리 꼬기 말. 자세(P0~P5)와 따로 붙는다. side: 1 = 오른다리를 위로, −1 = 왼다리를 위로.
 * 바른 자세에서 다리만 꼬았으면 state를 제목으로 쓰고, 다른 자세와 겹치면 note를 덧붙인다.
 */
export function legCrossWords(side: 1 | -1): { state: string; note: string; tip: string } {
  const leg = side > 0 ? "오른다리" : "왼다리";
  return {
    state: `${leg}를 꼬고 앉아 있어요`,
    note: `${leg}를 꼬았어요`,
    tip: "꼰 다리를 풀고 두 발을 바닥에 붙여 보세요",
  };
}

const BY_LABEL = new Map<string, PostureId>(
  (Object.entries(POSTURE_LABELS) as Array<[PostureId, string]>).map(([id, label]) => [label, id]),
);

/** 자세 코드나 화면 이름("전방 기울임")에서 자세 id를 찾는다. 모르면 null */
export function postureIdOf(idOrLabel: string | null | undefined): PostureId | null {
  if (!idOrLabel) return null;
  if (idOrLabel in POSTURE_WORDS) return idOrLabel as PostureId;
  return BY_LABEL.get(idOrLabel) ?? null;
}

/** 문장에 넣을 자세 이름. 모르는 값은 그대로 */
export function postureNoun(idOrLabel: string | null | undefined): string {
  const id = postureIdOf(idOrLabel);
  return id ? POSTURE_WORDS[id].noun : (idOrLabel ?? "다른 자세");
}

/** "앞으로 숙인 자세에서 오른쪽으로 기운 자세로 바뀌었어요" */
export function postureChange(from: string, to: string): string {
  return `${postureNoun(from)}에서 ${postureNoun(to)}로 바뀌었어요`;
}

/** 알림 문장: 무엇이, 얼마나 이어졌고, 무엇을 해 보면 되는지 */
export function alertSentence(
  id: PostureId | null | undefined,
  thresholdSec: number,
  legCross?: 1 | -1,
): { title: string; tip: string } {
  if (legCross) {
    const w = legCrossWords(legCross);
    return { title: `${w.note.replace("꼬았어요", "꼰 채")} ${thresholdSec}초가 넘었어요`, tip: w.tip };
  }
  if (!id || id === "P0") {
    return { title: `기준 자세에서 벗어난 채 ${thresholdSec}초가 넘었어요`, tip: "편하게 바로 앉아 보세요" };
  }
  const w = POSTURE_WORDS[id];
  return { title: `${w.noun}가 ${thresholdSec}초 넘게 이어지고 있어요`, tip: w.tip };
}
