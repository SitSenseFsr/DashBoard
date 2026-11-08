/**
 * globals.css의 디자인 토큰을 JS에서 쓰기 위한 사본. recharts, canvas처럼
 * CSS 변수를 직접 읽지 못하는 곳에서만 쓴다. 값을 바꾸면 globals.css도 같이 바꾼다.
 */
export const colors = {
  page: "#0E1012",
  surface: "#16191C",
  cardBorder: "#262A2F",
  grid: "#262A2F",
  heading: "#ECEDED",
  body: "#A9AEB4",
  muted: "#8C9298",
  primary: "#3987E5",
  primaryHover: "#2F74C7",
  primarySoft: "#1D2A3A",
  success: "#3DBE7A",
  successSoft: "#14201A",
  warning: "#F2B263",
  warningSoft: "#241D14",
  danger: "#E5484D",
  dangerSoft: "#2A1617",
  away: "#3A3F45",
} as const;

export type Tone = "primary" | "success" | "warning" | "danger" | "neutral" | "violet" | "cyan";

/** 아이콘 타일과 배지가 쓰는 (배경, 전경) 쌍 */
export const toneColors: Record<Tone, { bg: string; fg: string }> = {
  primary: { bg: colors.primarySoft, fg: colors.primary },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  neutral: { bg: "#2A2F35", fg: colors.body },
  violet: { bg: "#231F3A", fg: "#9085E9" },
  cyan: { bg: "#13272B", fg: "#3BB8CC" },
};
