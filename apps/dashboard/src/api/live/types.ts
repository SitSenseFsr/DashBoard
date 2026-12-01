/**
 * posture-server WebSocket 메시지 타입.
 * 원본 명세: apps/posture-server/contracts/ws-live.md (이 파일은 그 사본이 아니라 그 명세를 따르는 타입이다).
 * 모르는 필드는 무시하고, 모르는 type의 메시지는 버린다.
 */

export type PostureId = "P0" | "P1" | "P2" | "P3" | "P4" | "P5";

export const POSTURE_IDS: readonly PostureId[] = ["P0", "P1", "P2", "P3", "P4", "P5"];

/** 상세설계서 4.1 표 8 */
export const POSTURE_LABELS: Record<PostureId, string> = {
  P0: "기준 자세",
  P1: "전방 기울임",
  P2: "후방 기울임",
  P3: "좌측 기울임",
  P4: "우측 기울임",
  P5: "구부정한 자세",
};

/**
 * 다리 꼬기. 13개 좌판 학습 모델(posture-eval seat13)이 자세처럼 낸다: XR = 오른다리를 왼다리 위로, XL = 반대.
 * 화면은 자세(P0~P5)와 다리 꼬기를 따로 보이므로 store가 second.posture·alert의 XR/XL을 P0 + legCross로 바꿔 둔다.
 */
export type LegCrossId = "XR" | "XL";
export const LEG_CROSS_IDS: readonly LegCrossId[] = ["XR", "XL"];
export const LEG_CROSS_LABELS: Record<LegCrossId, string> = { XR: "오른다리 꼬기", XL: "왼다리 꼬기" };
/** 분류기가 낼 수 있는 판단 */
export type ModelClassId = PostureId | LegCrossId;

/** XR → 1(오른다리 위), XL → −1(왼다리 위), 나머지 0 */
export function legCrossSide(id: unknown): 1 | -1 | 0 {
  return id === "XR" ? 1 : id === "XL" ? -1 : 0;
}

export interface SensorPosition {
  id: string;
  /** frame.raw 인덱스(C<k>). 연결되지 않은 센서는 null */
  channel: number | null;
  row: number;
  col: number;
}

export interface SensorGrid {
  rows: number;
  cols: number;
  sensors: SensorPosition[];
}

export interface SensorLayout {
  /** row 0 = 앞(무릎 쪽), col 0 = 앉은 사람의 왼쪽 */
  seat: SensorGrid;
  /** row 0 = 위, col 0 = 왼쪽 */
  back: SensorGrid;
}

/** 착석 판정 규칙(posture-server sensors/presence.py) */
export interface SeatedRule {
  totalMin: number;
  minChannels?: number;
  pressedShare?: number;
  enterSeconds?: number;
  leaveSeconds?: number;
}

export interface HelloMessage {
  type: "hello";
  serverVersion: string;
  /** "replay"는 측정 CSV 재생. 참가자가 바뀔 때마다 user.name과 baseline이 그 참가자의 것으로 바뀐다 */
  source: "serial" | "mock" | "replay";
  channelCount: number;
  frameHz: number;
  layout: SensorLayout;
  /** minChannels·pressedShare·enterSeconds·leaveSeconds는 노이즈에 강한 착석 판정을 하는 서버만 보낸다 */
  seated: SeatedRule;
  alert: { thresholdMs: number; method?: "dashboard" | "vibration" };
  /** 지금 의자에 앉은 사용자(프로필). 브라우저 mock과 예전 서버에는 없다 */
  user?: { id: number; name: string } | null;
  /** 그 사용자가 사용 중인 Baseline. null이면 서버가 자세와 알림을 판단하지 않는다 */
  baseline?: { id: number; createdAt: string } | null;
  /** true면 앉은 사람이 `user`가 맞는지 확인을 기다리는 중이다. 이동안 서버는 판단도 기록도 하지 않는다. 예전 서버에는 없다 */
  confirm?: { pending: boolean };
  /** 지금 자세를 판단하는 분류기. 브라우저 mock과 예전 서버에는 없다 */
  model?: ModelSummary | null;
}

/** 자세 분류기. id가 "rules"면 임시 규칙, 그 밖에는 서버가 읽은 학습 모델 */
export interface ModelSummary {
  id: string;
  kind: "rules" | "sklearn" | "cnn";
  /** "rules", "random_forest", "svm" ... */
  name: string;
  inputConfig: "A" | "B" | "C" | null;
  nFeatures: number | null;
  classes: string[];
  nSamples: number | null;
  trainedSubjects: number | null;
  createdAt: string | null;
  /** 학습에서 뺀 측정 참가자로 낸 성적. 기록이 없으면 null */
  evaluation?: ModelEvaluation | null;
  /** false면 앉은 사람의 기준 자세 없이 앉자마자 판단한다(그 순간 값만 쓰는 모델이거나, 서버가 표준 기준 자세를 읽었다). 옛 서버에는 없다(있다고 본다) */
  needsBaseline?: boolean;
  /** 기준 자세에 견준 값을 쓰는가. true면 기준 자세를 재면 그 사람에게 맞춰진다. 옛 서버에는 없다 */
  usesBaseline?: boolean;
  /** 같은 시험 참가자를 기준 자세 없이(표준 기준 자세로) 판단한 성적. 기록이 없으면 null */
  evaluationWithoutBaseline?: ModelEvaluation | null;
}

export interface ModelEvaluation {
  accuracy: number;
  macroF1: number;
  nSamples: number;
  testSubjects: number;
  /** 자세 id별 재현율 */
  recall: Record<string, number>;
}

/** 그 1초에 대한 분류기의 판단 그대로(다수결 전). posture는 이 판단 5개의 다수결이다 */
export interface Inference {
  modelId: string;
  prediction: ModelClassId;
  /** 자세별 확률. 그 모델이 학습한 자세(다리 꼬기 포함)만 있다. 규칙은 null */
  proba: Partial<Record<ModelClassId, number>> | null;
}

/** 측정 CSV 재생일 때 그 1초에 재생한 참가자와 측정할 때 붙인 자세(정답). 참가자 사이 빈 의자면 posture가 null */
export interface ReplayNote {
  participant: string;
  posture: PostureId | null;
}

export type SerialState = "searching" | "connected" | "disconnected";

export interface StatusMessage {
  type: "status";
  /** Unix epoch ms */
  t: number;
  serial: SerialState;
  port: string | null;
  frameHz: number;
  lastFrameAgoMs: number | null;
}

export interface FrameMessage {
  type: "frame";
  t: number;
  seq: number;
  /** ADC 원시값 0~4095. 인덱스 k가 C<k> */
  raw: number[];
}

export interface CenterOfPressure {
  /** 왼쪽 -1 → 오른쪽 +1 */
  x: number;
  /** 앞 -1 → 뒤 +1 */
  y: number;
}

export interface Balance {
  /** (S_L − S_R) / (S_L + S_R + ε). 양수면 왼쪽이 무겁다 */
  leftRight: number;
  /** (S_F − S_B) / (S_F + S_B + ε). 양수면 앞쪽이 무겁다 */
  frontBack: number;
}

export interface BackPressure {
  median: number[];
  norm: number[];
}

export interface PostureResult {
  id: PostureId;
  label: string;
  /** 기준 자세(P0)를 벗어난 채 연속으로 유지된 시간. P0이거나 미착석이면 0 */
  deviationMs: number;
  /** 서버가 다리 꼬기(XR/XL)로 확정했으면 1 = 오른다리 위, −1 = 왼다리 위. id는 P0으로 바꿔 둔다(store) */
  legCross?: 1 | -1;
}

export interface AlertState {
  active: boolean;
  sinceMs: number | null;
  postureId: PostureId | null;
  /** 다리 꼬기 알림이면 1 = 오른다리 위, −1 = 왼다리 위(postureId는 P0) */
  legCross?: 1 | -1;
}

export interface SecondMessage {
  type: "second";
  t: number;
  frames: number;
  /** 접촉 불량으로 값이 없던 채널 번호(contracts/ws-live.md). 브라우저 mock과 예전 서버는 보내지 않는다 */
  missing?: number[];
  median: number[];
  norm: number[];
  total: number;
  seated: boolean;
  /** 이번 1초의 착석 근거: 프레임의 pressedShare 이상에서 눌린 채널 수와 그 부하 합(0~1씩). 옛 서버는 보내지 않는다 */
  presence?: { channels: number; load: number } | null;
  cop: CenterOfPressure | null;
  balance: Balance;
  /** 등받이가 연결되기 전까지 null */
  back: BackPressure | null;
  /** 모델이 생기기 전까지 null */
  posture: PostureResult | null;
  /** 알림 판단이 생기기 전까지 null */
  alert: AlertState | null;
  /** 판단하지 않은 초(미착석, Baseline 없음)와 예전 서버에서는 없거나 null */
  inference?: Inference | null;
  /** 측정 CSV 재생이 아니면 없거나 null */
  replay?: ReplayNote | null;
}

export type CalibrationState = "waiting_seat" | "measuring" | "waiting_stand" | "done" | "cancelled";

/** Calibration 진행 상황. 진행 중이면 1초마다, 끝날 때 1회 */
export interface CalibrationMessage {
  type: "calibration";
  t: number;
  id: number;
  userId: number;
  state: CalibrationState;
  /** 1부터 */
  round: number;
  rounds: number;
  roundSeconds: number;
  /** 이번 회차에 모은 초 */
  collected: number;
  warning: string | null;
  baselineId: number | null;
}

export type LiveMessage = HelloMessage | StatusMessage | FrameMessage | SecondMessage | CalibrationMessage;

export const LIVE_MESSAGE_TYPES: ReadonlySet<LiveMessage["type"]> = new Set([
  "hello",
  "status",
  "frame",
  "second",
  "calibration",
]);

export function isPostureId(v: unknown): v is PostureId {
  return typeof v === "string" && (POSTURE_IDS as readonly string[]).includes(v);
}
