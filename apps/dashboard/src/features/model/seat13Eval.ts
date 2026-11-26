import { POSTURE_COLORS } from "@/lib/posture";
import raw from "./seat13Eval.json";

/**
 * 13개 센서 방석 자세 분류 실험 결과. seat13Eval.json은 posture-eval의 `seat13-report`가 만든다.
 * 집계는 모두 그쪽에서 하고, 이 화면은 그린다.
 */
export const CLASS_IDS = ["P0", "P1", "P2", "P3", "P4", "XR", "XL"] as const;
export type ClassId = (typeof CLASS_IDS)[number];

const MODEL_IDS = ["random_forest", "logistic_regression", "knn"] as const;
export type ModelId = (typeof MODEL_IDS)[number];

export interface Seat13Eval {
  date: string;
  subjects: string[];
  classes: ClassId[];
  protocol: { postures: number; secondsPerPosture: number; windowSeconds: number; inputConfig: string };
  /** 설정마다 한 명씩 빼고 시험한 평균. 증강은 seed마다 값이 하나씩 있다 */
  settings: { model: ModelId; augment: boolean; accuracy: number[]; macroF1: number[] }[];
  recall: Record<"noAugment" | "augment", Record<ClassId, number>>;
  perSubject: { id: string; noAugment: number; augment: number }[];
  /** 행 = 실제 자세, 열 = 모델 판단(CLASS_IDS 순서), 8명 합 */
  confusion: number[][];
  transfer: {
    trainedOn: string[];
    testedOn: string[];
    fewerPeople: number;
    allPeople: number;
    perSubject: { id: string; fewerPeople: number; allPeople: number }[];
  };
}

function parse(data: typeof raw): Seat13Eval {
  // 혼동행렬과 재현율이 자세 순서에 기대므로 순서가 다르면 그리지 않는다
  if (data.classes.join() !== CLASS_IDS.join()) throw new Error(`seat13Eval.json: 자세 순서가 다름 (${data.classes.join()})`);
  const unknown = data.settings.find((s) => !(MODEL_IDS as readonly string[]).includes(s.model));
  if (unknown) throw new Error(`seat13Eval.json: 모르는 모델 ${unknown.model}`);
  return data as Seat13Eval;
}

export const SEAT13_EVAL = parse(raw);

/** 자세 이름과 색. P0~P4는 앱 자세 팔레트, 다리 꼬기는 globals.css의 --color-posture-xr/xl */
export const CLASS_INFO: Record<ClassId, { name: string; short: string; color: string }> = {
  P0: { name: "바른 자세", short: "바름", color: POSTURE_COLORS.P0 },
  P1: { name: "앞으로 숙임", short: "숙임", color: POSTURE_COLORS.P1 },
  P2: { name: "뒤로 기댐", short: "기댐", color: POSTURE_COLORS.P2 },
  P3: { name: "왼쪽 기울임", short: "왼쪽", color: POSTURE_COLORS.P3 },
  P4: { name: "오른쪽 기울임", short: "오른쪽", color: POSTURE_COLORS.P4 },
  XR: { name: "오른다리 꼼", short: "오른다리", color: "var(--color-posture-xr)" },
  XL: { name: "왼다리 꼼", short: "왼다리", color: "var(--color-posture-xl)" },
};

export const MODEL_INFO: Record<ModelId, { name: string; how: string }> = {
  random_forest: { name: "랜덤 포레스트", how: "판단 나무 여러 개가 투표해서 정해요" },
  logistic_regression: { name: "로지스틱 회귀", how: "센서 값마다 무게를 곱해 더한 점수로 정해요" },
  knn: { name: "KNN", how: "학습한 표본 중 가장 비슷한 몇 개를 보고 정해요" },
};

/**
 * 0.7625 → "76.2". .5는 짝수 쪽으로 반올림해 posture-eval README 표(Python)와 같은 숫자를 낸다.
 * Math.round는 92.5를 93으로 올려 README의 92와 달라진다.
 */
export function percent(v: number, digits = 0): string {
  const x = Number((v * 100 * 10 ** digits).toFixed(6));
  const floor = Math.floor(x);
  const n = x - floor === 0.5 ? floor + (floor % 2) : Math.round(x);
  return (n / 10 ** digits).toFixed(digits);
}
