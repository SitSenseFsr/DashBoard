import type { PostureId, SecondMessage } from "@/api/live/types";
import { POSTURE_IDS } from "@/api/live/types";

/**
 * second 메시지에서 세션 통계를 센다. 자세 판단이나 지속시간 계산을 다시 하지 않고,
 * 서버가 보낸 seated/posture/alert 값을 1초 단위로 더하기만 한다.
 * 지금은 브라우저가 연결된 동안의 세션 통계다. 하루 단위 기록은 posture-server의 기록 API가 생기면 그 값을 쓴다.
 */

export type PostureBucket = PostureId | "unclassified" | "away";

export interface SessionStats {
  /** 버킷별 누적 초 */
  seconds: Record<PostureBucket, number>;
  /** 착석한 초 */
  seatedSeconds: number;
  /** 받은 second 메시지 수 */
  totalSeconds: number;
  /** alert.active가 false → true로 바뀐 횟수 */
  alertCount: number;
  /** 지금 상태(자세 또는 미착석)가 시작된 시각. 데이터가 없으면 null */
  stateSinceT: number | null;
  /** 직전 second의 상태 키 */
  lastKey: PostureBucket | null;
  lastAlertActive: boolean;
  lastT: number | null;
}

const emptyBuckets = (): Record<PostureBucket, number> => ({
  P0: 0,
  P1: 0,
  P2: 0,
  P3: 0,
  P4: 0,
  P5: 0,
  unclassified: 0,
  away: 0,
});

export function emptySessionStats(): SessionStats {
  return {
    seconds: emptyBuckets(),
    seatedSeconds: 0,
    totalSeconds: 0,
    alertCount: 0,
    stateSinceT: null,
    lastKey: null,
    lastAlertActive: false,
    lastT: null,
  };
}

export function bucketOf(second: SecondMessage): PostureBucket {
  if (!second.seated) return "away";
  return second.posture?.id ?? "unclassified";
}

/** 새 객체를 돌려준다(입력은 바꾸지 않는다) */
export function addSecond(stats: SessionStats, second: SecondMessage): SessionStats {
  const key = bucketOf(second);
  const seconds = { ...stats.seconds, [key]: stats.seconds[key] + 1 };
  const alertActive = second.alert?.active === true;
  return {
    seconds,
    seatedSeconds: stats.seatedSeconds + (second.seated ? 1 : 0),
    totalSeconds: stats.totalSeconds + 1,
    alertCount: stats.alertCount + (alertActive && !stats.lastAlertActive ? 1 : 0),
    // 1초 메시지는 그 1초가 끝난 시각을 t로 가진다. 새 상태의 시작은 그 1초의 시작이다.
    stateSinceT: key === stats.lastKey && stats.stateSinceT !== null ? stats.stateSinceT : second.t - 1000,
    lastKey: key,
    lastAlertActive: alertActive,
    lastT: second.t,
  };
}

/** seconds 버퍼(최근 600초 등)만으로 같은 통계를 다시 센다 */
export function summarizeSeconds(seconds: readonly SecondMessage[]): SessionStats {
  return seconds.reduce(addSecond, emptySessionStats());
}

/** 지금 상태가 이어진 시간(ms). 데이터가 없으면 0 */
export function currentStateDurationMs(stats: SessionStats): number {
  if (stats.stateSinceT === null || stats.lastT === null) return 0;
  return Math.max(0, stats.lastT - stats.stateSinceT);
}

export interface BucketShare {
  key: PostureBucket;
  seconds: number;
  /** 0~100. 전체가 0이면 0 */
  pct: number;
}

/** 도넛과 범례용. P0~P5, 분류 전, 자리 비움 순서. 0초인 '분류 전'은 뺀다 */
export function bucketShares(stats: SessionStats): BucketShare[] {
  const keys: PostureBucket[] = [...POSTURE_IDS, "unclassified", "away"];
  const total = stats.totalSeconds;
  return keys
    .filter((key) => key !== "unclassified" || stats.seconds.unclassified > 0)
    .map((key) => ({
      key,
      seconds: stats.seconds[key],
      pct: total > 0 ? (stats.seconds[key] / total) * 100 : 0,
    }));
}
