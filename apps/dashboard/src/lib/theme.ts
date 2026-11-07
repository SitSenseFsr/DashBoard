/**
 * globals.css의 디자인 토큰을 JS에서 쓰기 위한 사본. recharts, canvas처럼
 * CSS 변수를 직접 읽지 못하는 곳에서만 쓴다. 값을 바꾸면 globals.css도 같이 바꾼다.
 */
export const colors = {
  page: "#F4F6FB",
  surface: "#FFFFFF",
  cardBorder: "#E9EDF5",
  grid: "#EEF1F6",
  heading: "#0F172A",
  body: "#475569",
  muted: "#94A3B8",
  primary: "#2F5BEA",
  primaryHover: "#2449C7",
  primarySoft: "#EEF2FF",
  success: "#16A34A",
  successSoft: "#ECFDF3",
  warning: "#F5A524",
  warningSoft: "#FFF7E6",
  danger: "#E5484D",
  dangerSoft: "#FEF2F2",
  away: "#CBD5E1",
  figureBody: "#D6DCE6",
  figureLimb: "#BCC5D3",
  figureChair: "#A9B4C4",
} as const;

export type Tone = "primary" | "success" | "warning" | "danger" | "neutral" | "violet" | "cyan";

/** 아이콘 타일과 배지가 쓰는 (배경, 전경) 쌍 */
export const toneColors: Record<Tone, { bg: string; fg: string }> = {
  primary: { bg: colors.primarySoft, fg: colors.primary },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: "#B7791F" },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  neutral: { bg: "#F1F5F9", fg: colors.body },
  violet: { bg: "#F3EEFF", fg: "#8B5CF6" },
  cyan: { bg: "#E6F9FC", fg: "#0891B2" },
};
