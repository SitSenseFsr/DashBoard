import { createStoredChoice } from "@/lib/storedChoice";

/**
 * 착석 습관 설정(#86, #90). 브라우저에 저장한다.
 * - goal: stand(일어서기 목표) 또는 move(서기 어려운 사람을 위한 자세 바꾸기 목표)
 * - interval: 이어 앉기 안내 간격(분)
 * - nudge: 화면 안내를 보일지
 */
export const HABIT_GOALS = [
  { value: "stand", label: "일어서기" },
  { value: "move", label: "자세 바꾸기" },
] as const;
export type HabitGoal = (typeof HABIT_GOALS)[number]["value"];
export const useHabitGoal = createStoredChoice<HabitGoal>("sitsense.habitGoal", ["stand", "move"], "stand");

export const HABIT_INTERVALS = [
  { value: "30", label: "30분" },
  { value: "60", label: "60분" },
] as const;
export type HabitInterval = (typeof HABIT_INTERVALS)[number]["value"];
export const useHabitInterval = createStoredChoice<HabitInterval>("sitsense.habitInterval", ["30", "60"], "30");
export const intervalMs = (v: HabitInterval) => Number(v) * 60 * 1000;

export const useHabitNudge = createStoredChoice<"on" | "off">("sitsense.habitNudge", ["on", "off"], "on");
