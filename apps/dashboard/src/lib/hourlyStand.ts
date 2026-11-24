import type { PostureId } from "@/api/live/types";
import type { HabitGoal } from "@/lib/habitPrefs";
import { BREAK_MIN_SEC, POSTURE_HOLD_SEC, type SittingEntry, GAP_MS } from "@/lib/sittingStats";

/**
 * 시간마다 일어서기(#86). 정시부터 다음 정시까지 한 번이라도 목표를 채웠는지 시(hour)마다 센다.
 * - stand: BREAK_MIN_SEC 초 넘게 이어 자리를 비움
 * - move: 다른 자세가 POSTURE_HOLD_SEC 초 넘게 이어짐(sittingStats의 "자세를 바꾼 횟수"와 같은 기준)
 * 1초 기록은 최근 60분만 있으므로 채운 시는 날짜별로 브라우저에 모아 둔다.
 */


export interface DayRecord {
  /** 오늘 처음 기록이 있었던 시(0~23) */
  first: number | null;
  stand: number[];
  move: number[];
}

export const emptyDay = (): DayRecord => ({ first: null, stand: [], move: [] });

/** 로컬 날짜 "2026-11-21" */
export function dayKey(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 기록에서 목표를 채운 시(0~23)를 오늘 것만 고른다 */
export function metHoursToday(entries: readonly SittingEntry[], goal: HabitGoal, today: string): Set<number> {
  const met = new Set<number>();
  const mark = (t: number) => {
    if (dayKey(t) === today) met.add(new Date(t).getHours());
  };
  let awayRun = 0;
  let stable: PostureId | null = null;
  let cand: PostureId | null = null;
  let candRun = 0;
  let prevT: number | null = null;

  for (const e of entries) {
    if (prevT !== null && e.t - prevT > GAP_MS) {
      awayRun = 0;
      cand = null;
      candRun = 0;
    }
    prevT = e.t;
    if (e.key === "away") {
      awayRun++;
      if (goal === "stand" && awayRun === BREAK_MIN_SEC) mark(e.t);
      cand = null;
      candRun = 0;
      continue;
    }
    awayRun = 0;
    if (e.key === "unclassified") continue;
    if (e.key === cand) candRun++;
    else {
      cand = e.key;
      candRun = 1;
    }
    if (candRun === POSTURE_HOLD_SEC && cand !== stable) {
      if (goal === "move" && stable !== null) mark(e.t);
      stable = cand;
    }
  }
  return met;
}

/** 저장된 기록과 지금 기록을 합친다 */
export function mergeDay(stored: DayRecord, entries: readonly SittingEntry[], today: string): DayRecord {
  const todays = entries.filter((e) => dayKey(e.t) === today);
  const firstLive = todays.length ? new Date(todays[0].t).getHours() : null;
  const first = stored.first === null ? firstLive : firstLive === null ? stored.first : Math.min(stored.first, firstLive);
  const union = (a: number[], b: Set<number>) => [...new Set([...a, ...b])].sort((x, y) => x - y);
  return {
    first,
    stand: union(stored.stand, metHoursToday(entries, "stand", today)),
    move: union(stored.move, metHoursToday(entries, "move", today)),
  };
}

/** 저장된 문자열을 읽는다. 모양이 틀리면 빈 기록 */
export function parseDay(raw: string | null): DayRecord {
  if (!raw) return emptyDay();
  try {
    const v = JSON.parse(raw) as Partial<DayRecord>;
    const hours = (a: unknown) =>
      Array.isArray(a) ? a.filter((h): h is number => Number.isInteger(h) && h >= 0 && h < 24) : [];
    const first = Number.isInteger(v.first) && (v.first as number) >= 0 && (v.first as number) < 24 ? (v.first as number) : null;
    return { first, stand: hours(v.stand), move: hours(v.move) };
  } catch {
    return emptyDay();
  }
}

// 날짜별 저장. 같은 화면과 다른 탭이 바꿔도 따라간다. 저장소 접근은 모두 try/catch로 감싼다
const EVENT = "sitsense:standHours";
/** 저장소를 못 쓰는 브라우저(개인 정보 보호 모드 등)에서는 이 값만 쓴다 */
const mem = new Map<string, string>();
let storageOk = true;

export const storageKey = (day: string) => `sitsense.standHours.${day}`;
export const subscribe = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", fn);
  };
};
export function readRaw(key: string): string | null {
  if (!storageOk) return mem.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    storageOk = false;
    return mem.get(key) ?? null;
  }
}
export function writeRaw(key: string, v: string) {
  mem.set(key, v);
  try {
    window.localStorage.setItem(key, v);
  } catch {
    storageOk = false;
  }
  window.dispatchEvent(new Event(EVENT));
}
