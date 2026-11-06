import type { SecondMessage } from "@/api/live";
import { finite } from "@/lib/posture";

/** 최근 n초 */
export function lastN<T>(items: readonly T[], n: number): readonly T[] {
  return items.length > n ? items.slice(items.length - n) : items;
}

/** 왼쪽 비율(%) = (1 + leftRight) / 2. 0~100으로 자른다 */
export function leftPercent(leftRight: number | null | undefined): number {
  const lr = Math.min(1, Math.max(-1, finite(leftRight)));
  return Math.round(((1 + lr) / 2) * 100);
}

export type DeviationState = "none" | "deviating" | "long" | "alert";

/** 화면 표시용 단계. 판단 자체는 서버 값(deviationMs, alert.active)을 그대로 쓴다 */
export function deviationState(second: SecondMessage | null): DeviationState {
  if (second?.alert?.active) return "alert";
  const ms = finite(second?.posture?.deviationMs);
  if (ms > 15_000) return "long";
  if (ms > 0) return "deviating";
  return "none";
}
