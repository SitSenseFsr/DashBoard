import { POSTURE_IDS, type PostureId } from "@/api/live/types";
import type { PostureBucket } from "@/lib/accumulate";

/**
 * 착석 습관 지표(#73). 1초 기록에서 앉은 시간, 이어 앉은 길이, 일어난 횟수, 자세를 바꾼 횟수를 센다.
 *
 * 근거가 있는 쪽부터 고른 지표다. 앉아 있는 총시간과 오래 끊지 않고 앉기는 건강 지침이 다루는 값이고,
 * "바른 자세" 비율은 건강과의 관계가 확립되지 않아 참고용으로만 보인다. 진단이나 위험 점수를 만들지 않는다.
 */

/** 이만큼 이어 앉으면 한 번 일어나 보라고 안내한다(30분마다 끊어 앉기) */
export const LONG_SIT_MS = 30 * 60 * 1000;
/** 이 초 이상 연달아 자리를 비워야 "일어났다"로 본다. 잠깐 엉덩이를 든 것은 이어 앉은 것으로 본다 */
export const BREAK_MIN_SEC = 5;
/** 새 자세가 이 초 이상 이어져야 "자세를 바꿨다"로 센다. 잠깐 흔들린 것은 세지 않는다 */
export const POSTURE_HOLD_SEC = 3;
/** 기록 사이가 이만큼 비면(브라우저 연결 끊김 등) 이어 앉은 구간을 끊는다. 일어난 횟수에는 넣지 않는다 */
export const GAP_MS = 5000;

export interface SittingEntry {
  t: number;
  key: PostureBucket;
}

export interface SittingStats {
  /** 기록이 덮는 시간(초) */
  coveredSec: number;
  seatedSec: number;
  /** 지금 이어 앉고 있는 시간(초). 자리를 비웠으면 0 */
  currentBoutSec: number;
  seatedNow: boolean;
  longestBoutSec: number;
  /** 30분 넘게 이어 앉은 구간 수(지금 구간 포함) */
  longBouts: number;
  standUps: number;
  postureChanges: number;
  /** 자세별 앉은 시간(초). 분류 전은 unclassified */
  share: Record<PostureId | "unclassified", number>;
}

export function sittingStats(entries: readonly SittingEntry[]): SittingStats {
  const share = Object.fromEntries([...POSTURE_IDS, "unclassified"].map((k) => [k, 0])) as SittingStats["share"];
  const bouts: number[] = [];
  let seatedSec = 0;
  let bout = 0;
  let inBout = false;
  let awayRun = 0;
  let standUps = 0;
  let postureChanges = 0;
  let stable: PostureId | null = null;
  let cand: PostureId | null = null;
  let candRun = 0;
  let prevT: number | null = null;

  const endBout = () => {
    if (inBout) bouts.push(bout);
    bout = 0;
    inBout = false;
  };

  for (const e of entries) {
    if (prevT !== null && e.t - prevT > GAP_MS) {
      endBout();
      awayRun = 0;
    }
    prevT = e.t;
    if (e.key === "away") {
      awayRun++;
      if (inBout && awayRun === BREAK_MIN_SEC) {
        endBout();
        standUps++;
      }
      cand = null;
      candRun = 0;
      continue;
    }
    // 잠깐 비운 몇 초는 이어 앉은 것으로 셈한다
    if (inBout && awayRun > 0) bout += awayRun;
    awayRun = 0;
    inBout = true;
    bout++;
    seatedSec++;
    if (e.key === "unclassified") {
      share.unclassified++;
      continue;
    }
    share[e.key]++;
    if (e.key === cand) candRun++;
    else {
      cand = e.key;
      candRun = 1;
    }
    if (candRun === POSTURE_HOLD_SEC && cand !== stable) {
      if (stable !== null) postureChanges++;
      stable = cand;
    }
  }

  const currentBoutSec = inBout ? bout : 0;
  const all = inBout ? [...bouts, bout] : bouts;
  const first = entries[0]?.t;
  const last = entries[entries.length - 1]?.t;
  return {
    coveredSec: first !== undefined && last !== undefined ? Math.round((last - first) / 1000) + 1 : 0,
    seatedSec,
    currentBoutSec,
    seatedNow: inBout && awayRun === 0,
    longestBoutSec: all.length ? Math.max(...all) : 0,
    longBouts: all.filter((s) => s * 1000 >= LONG_SIT_MS).length,
    standUps,
    postureChanges,
    share,
  };
}
