import { POSTURE_IDS, POSTURE_LABELS, type PostureId } from "@/api/live/types";

export { POSTURE_IDS, POSTURE_LABELS };
export type { PostureId };

/** 자세 팔레트. globals.css의 --color-posture-*와 같은 값 */
export const POSTURE_COLORS: Record<PostureId, string> = {
  P0: "#3987E5",
  P1: "#D95926",
  P2: "#199E70",
  P3: "#C98500",
  P4: "#D55181",
  P5: "#9085E9",
};

/** 좁은 칸에 쓰는 짧은 자세 이름 */
export const POSTURE_SHORT: Record<PostureId, string> = { P0: "기준", P1: "전방", P2: "후방", P3: "좌측", P4: "우측", P5: "구부정" };

/** 미착석(자세가 아니라 seated=false) */
export const AWAY_COLOR = "#3A3F45";
export const AWAY_LABEL = "자리 비움";

export function postureLabel(id: PostureId | null | undefined): string {
  return id ? POSTURE_LABELS[id] : AWAY_LABEL;
}

export function postureColor(id: PostureId | null | undefined): string {
  return id ? POSTURE_COLORS[id] : AWAY_COLOR;
}

const safe = (ms: number) => (Number.isFinite(ms) && ms > 0 ? ms : 0);

/** 125000 → "02:05". 한 시간이 넘으면 "1:02:05" */
export function formatClock(ms: number): string {
  const total = Math.floor(safe(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 4500000 → "1시간 15분", 750000 → "12분 30초", 45000 → "45초" */
export function formatDuration(ms: number): string {
  const total = Math.floor(safe(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분 ${s}초`;
  return `${s}초`;
}

/** 한 시간 미만은 mm:ss, 그 이상은 "h시간 m분" */
export function formatDurationCompact(ms: number): string {
  return safe(ms) >= 3_600_000 ? formatDuration(ms) : formatClock(ms);
}

/** 2026-11-06 → "2026년 11월 6일 (목)" */
export function formatKoreanDate(date: Date): string {
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][date.getDay()];
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 (${weekday})`;
}

/** epoch ms → "21:05:30" */
export function formatTimeOfDay(t: number, withSeconds = true): string {
  const d = new Date(t);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (!withSeconds) return `${hh}:${mm}`;
  return `${hh}:${mm}:${String(d.getSeconds()).padStart(2, "0")}`;
}

/** NaN/Infinity를 0으로 바꾼다 */
export function finite(v: number | null | undefined, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
