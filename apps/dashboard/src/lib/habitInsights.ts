import type { PostureId } from "@/api/live/types";
import { BREAK_MIN_SEC, POSTURE_HOLD_SEC, type SittingEntry, GAP_MS } from "@/lib/sittingStats";

/**
 * 자세 다양성과 휴식 품질(#88). 1초 기록에서 한 자세를 이어 간 길이와 일어난 뒤 비운 길이를 센다.
 *
 * 자세와 허리 통증의 인과는 약하다. 그래서 "바른 자세"를 채점하지 않고 "자주 바꾸기"만 본다.
 * 자세를 바꿨다·일어났다의 기준은 sittingStats와 같은 상수를 쓴다.
 */

/** 휴식 길이 구간 경계(초): 1분 미만은 짧은 휴식, 5분 이상은 충분한 휴식 */
const SHORT_BREAK_SEC = 60;
const ENOUGH_BREAK_SEC = 5 * 60;

export interface PostureHold {
  id: PostureId;
  sec: number;
}

export interface BreakBuckets {
  short: number;
  normal: number;
  enough: number;
}

export interface HabitInsightStats {
  /** 한 자세로 가장 오래 이어 간 구간. 아직 없으면 null */
  longestHold: PostureHold | null;
  /** 지금 이어 가고 있는 자세. 일어났거나 아직 정해지지 않았으면 null */
  currentHold: PostureHold | null;
  /** 끝난 휴식(일어났다가 다시 앉음)의 길이 구간별 횟수 */
  breaks: BreakBuckets;
  /** 가장 최근에 끝난 휴식 길이(초) */
  lastBreakSec: number | null;
}

export function habitInsights(entries: readonly SittingEntry[]): HabitInsightStats {
  const breaks: BreakBuckets = { short: 0, normal: 0, enough: 0 };
  let lastBreakSec: number | null = null;
  let longestHold: PostureHold | null = null;
  let stable: PostureId | null = null;
  let holdSec = 0;
  let cand: PostureId | null = null;
  let candRun = 0;
  let seated = false;
  /** 앉아 있다가 일어나 아직 비우는 중. 기록이 비운 상태로 시작하면 휴식으로 세지 않는다 */
  let stoodUp = false;
  let awayRun = 0;
  let prevT: number | null = null;

  const endHold = (sec: number) => {
    if (stable !== null && (!longestHold || sec > longestHold.sec)) longestHold = { id: stable, sec };
    stable = null;
    holdSec = 0;
  };

  for (const e of entries) {
    if (prevT !== null && e.t - prevT > GAP_MS) {
      // 끊긴 동안은 알 수 없으므로 이어 가던 자세와 비우던 시간을 모두 버린다
      endHold(holdSec);
      seated = false;
      stoodUp = false;
      awayRun = 0;
      cand = null;
      candRun = 0;
    }
    prevT = e.t;

    if (e.key === "away") {
      awayRun++;
      if (seated && awayRun === BREAK_MIN_SEC) {
        // 일어났다. 자세 이어 가기는 여기서 끝난다
        endHold(holdSec);
        seated = false;
        stoodUp = true;
      }
      cand = null;
      candRun = 0;
      continue;
    }

    if (stoodUp) {
      // 다시 앉았다. 비운 길이를 구간에 넣는다
      const bucket = awayRun < SHORT_BREAK_SEC ? "short" : awayRun < ENOUGH_BREAK_SEC ? "normal" : "enough";
      breaks[bucket]++;
      lastBreakSec = awayRun;
      stoodUp = false;
    }
    // 잠깐 비운 몇 초는 같은 자세를 이어 간 것으로 본다
    if (seated && stable !== null) holdSec += awayRun;
    awayRun = 0;
    seated = true;
    if (stable !== null) holdSec++;

    if (e.key === "unclassified") continue;
    if (e.key === cand) candRun++;
    else {
      cand = e.key;
      candRun = 1;
    }
    if (candRun === POSTURE_HOLD_SEC && cand !== stable) {
      // 새 자세가 자리 잡았다. 그 3초는 새 자세 몫이다
      if (stable !== null) endHold(holdSec - POSTURE_HOLD_SEC);
      stable = cand;
      holdSec = POSTURE_HOLD_SEC;
    }
  }

  const currentHold: PostureHold | null = seated && stable !== null ? { id: stable, sec: holdSec } : null;
  const finished = longestHold as PostureHold | null;
  const longest = currentHold && (!finished || currentHold.sec > finished.sec) ? currentHold : finished;
  return { longestHold: longest, currentHold, breaks, lastBreakSec };
}

