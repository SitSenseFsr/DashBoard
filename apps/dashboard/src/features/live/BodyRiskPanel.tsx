"use client";

import { CAUTION, HIGH, REGION_LABELS, RISK_KEYS, SHOW_FROM, riskLevel, riskRGB, type RiskKey } from "./scene/bodyRisk";
import type { RiskSnapshot } from "./scene/SeatScene";
import { postureChange, postureNoun } from "@/lib/postureWords";

export type RiskLevel = ReturnType<typeof riskLevel>;

function rank(l: RiskLevel): number {
  return l === "높음" ? 2 : l === "주의" ? 1 : 0;
}

/** 부담 로그 한 줄: 단계가 바뀐 기록(level) 또는 뼈가 사라진 기록과 이유(hide) */
export type RiskLogEntry = {
  id: number;
  t: number;
  key: RiskKey;
  /** 그때 화면에 보이던 자세 이름 */
  posture: string;
} & ({ kind: "level"; from: RiskLevel; to: RiskLevel } | { kind: "hide"; reason: string });

/** 로그를 만들 때 부위별로 기억하는 이전 상태 */
export interface RiskTracker {
  levels: Partial<Record<RiskKey, RiskLevel>>;
  /** 지금 뼈가 보이는 부위와, 보이기 시작했을 때의 자세 이름 */
  bones: Partial<Record<RiskKey, string>>;
}

export const createRiskTracker = (): RiskTracker => ({ levels: {}, bones: {} });

const LOG_MAX = 100;
/** 단계를 내릴 때는 경계보다 이만큼 더 내려가야 한다(경계 근처에서 로그가 떨리지 않게) */
const HYSTERESIS = 0.04;
/** 뼈는 SHOW_FROM 아래로 내려가면 숨긴 것으로 보고, 이만큼 더 올라와야 다시 보인 것으로 본다 */
const BONE_HYSTERESIS = 0.02;

function levelWithHysteresis(v: number, prev: RiskLevel): RiskLevel {
  const raw = riskLevel(v);
  if (rank(raw) >= rank(prev)) return raw;
  if (prev === "높음" && v > HIGH - HYSTERESIS) return "높음";
  if (prev !== "낮음" && v > CAUTION - HYSTERESIS) return "주의";
  return raw;
}
let nextLogId = 1;

/** 부담 단계가 바뀐 것을 말로: "부담이 높음으로 올라갔어요", "괜찮아졌어요" */
function levelChange(to: RiskLevel, up: boolean): string {
  if (to === "낮음") return "괜찮아졌어요";
  const withRo = to === "높음" ? "높음으로" : `${to}로`;
  return up ? `부담이 ${withRo} 올라갔어요` : `부담이 ${withRo} 내려갔어요`;
}

const fmtDeg = (x: number) => `${Math.abs(x).toFixed(0)}°`;

/** 같은 자세에서 뼈가 사라졌을 때, 그 부위 점수를 내린 값을 사람이 읽을 말로 */
function sameposeReason(k: RiskKey, s: RiskSnapshot): string {
  const a = s.angles;
  if (k === "neck") return `목 기울기가 ${fmtDeg(a.neck)}로 줄었어요(10° 넘으면 올라감)`;
  if (k === "thoracic" || k === "lumbar") return `몸통 굽힘 ${fmtDeg(a.flex)}, 등 굽음 ${fmtDeg(a.curve)}로 몸이 펴졌어요`;
  if (k === "ischL" || k === "ischR") return "좌판 뒤쪽 압력이 줄었어요";
  return "자세 비율이 바뀌어 이 부위 몫이 줄었어요";
}

/**
 * 이전 상태와 비교해 로그 줄을 만든다(최신이 앞).
 * - 단계(낮음/주의/높음)가 바뀐 부위: 지속 시간 가중을 곱한 점수(risk) 기준
 * - 뼈가 사라진 부위: 뼈 표시 점수(show)가 SHOW_FROM 아래로 내려간 때, 이유를 함께 남긴다
 * tracker는 호출한 쪽이 들고 있고 이 함수가 갱신한다.
 * React 상태 갱신 함수 안에서 부르지 않는다(개발 모드에서 두 번 불려 변화가 사라진다).
 */
export function diffRisk(tracker: RiskTracker, snapshot: RiskSnapshot, posture: string, now: number): RiskLogEntry[] {
  const added: RiskLogEntry[] = [];
  for (const k of RISK_KEYS) {
    const from = tracker.levels[k] ?? "낮음";
    const to = levelWithHysteresis(snapshot.risk[k], from);
    tracker.levels[k] = to;
    const level: RiskLogEntry | null = to !== from ? { id: nextLogId++, t: now, key: k, posture, kind: "level", from, to } : null;

    const v = snapshot.show[k];
    const since = tracker.bones[k];
    if (since === undefined) {
      if (v >= SHOW_FROM + BONE_HYSTERESIS) tracker.bones[k] = posture;
    } else if (v < SHOW_FROM) {
      delete tracker.bones[k];
      // 사용자에게는 자세 코드와 점수 대신 몸이 어떻게 바뀌었는지를 적는다(#71)
      const why = since !== posture ? postureChange(since, posture) : sameposeReason(k, snapshot);
      // 같은 순간 단계가 "해소"로 내려간 줄은 이 줄이 대신한다
      added.push({ id: nextLogId++, t: now, key: k, posture, kind: "hide", reason: why });
      if (level && level.kind === "level" && level.to !== "낮음") added.push(level);
      continue;
    }
    if (level) added.push(level);
  }
  return added.reverse();
}

export function prependRiskLog(log: readonly RiskLogEntry[], added: RiskLogEntry[]): readonly RiskLogEntry[] {
  return added.length ? [...added, ...log].slice(0, LOG_MAX) : log;
}

const LEVEL_COLOR: Record<RiskLevel, string> = { 낮음: "text-muted", 주의: "text-warning", 높음: "text-danger" };

const clock = (t: number) => {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
};

const signedDeg = (x: number) => (x > 0.5 ? "+" : x < -0.5 ? "−" : "") + Math.abs(x).toFixed(0) + "°";

/** 부위 부담 보기가 켜져 있을 때 오른쪽에 보이는 부위별 점수와 자세 각도(#33) */
export function BodyRiskPanel({ snapshot, log, onClear }: { snapshot: RiskSnapshot; log: readonly RiskLogEntry[]; onClear: () => void }) {
  const { risk, angles, anatomy } = snapshot;
  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-[#6b4a22] bg-surface px-5 py-[18px]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">부위 부담 (추정)</h2>
        <span className="text-[12px] text-muted">
          {anatomy === "loading"
            ? "골격 불러오는 중"
            : anatomy === "error"
              ? "골격 없이 피부 색만"
              : RISK_KEYS.some((k) => snapshot.show[k] >= SHOW_FROM)
                ? "부담 큰 부위만 뼈 표시"
                : "지금은 부담 큰 부위가 없어 뼈가 보이지 않습니다"}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        {RISK_KEYS.map((k) => {
          const v = risk[k];
          const [r, g, b] = riskRGB(v).map(Math.round);
          const level = riskLevel(v);
          return (
            <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)_34px] items-center gap-2 text-[12px] text-body">
              <span className="truncate">{REGION_LABELS[k]}</span>
              <div className="h-1.5 overflow-hidden rounded-full bg-track">
                <span className="block h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.round(v * 100)}%`, background: `rgb(${r},${g},${b})` }} />
              </div>
              <b className={`text-right font-medium ${level === "높음" ? "text-danger" : level === "주의" ? "text-warning" : "text-muted"}`}>{level}</b>
            </div>
          );
        })}
      </div>
      <dl className="grid grid-cols-4 gap-1.5 text-center">
        <Angle label="몸통 굽힘" value={signedDeg(angles.flex)} />
        <Angle label="옆 기울기" value={signedDeg(angles.side)} />
        <Angle label="목 기울기" value={signedDeg(angles.neck)} />
        <Angle label="등 굽음" value={`${angles.curve.toFixed(0)}°`} />
        <Angle label="몸통 점수" value={`${angles.trunkScore} / 5`} />
        <Angle label="목 점수" value={`${angles.neckScore} / 3`} />
        <Angle label="같은 자세" value={`${Math.floor(angles.minutes)}분`} />
        <Angle label="기준" value="REBA" />
      </dl>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-body">부담 로그</h3>
          {log.length ? (
            <button type="button" onClick={onClear} className="text-[12px] text-muted hover:text-heading">
              지우기
            </button>
          ) : null}
        </div>
        {log.length ? (
          <ol aria-live="polite" className="flex max-h-[220px] flex-col gap-1 overflow-y-auto pr-1">
            {log.map((e) => {
              if (e.kind === "hide")
                return (
                  <li key={e.id} className="flex flex-col gap-0.5 rounded-[8px] bg-page px-2.5 py-1.5 text-[12px]">
                    <div className="grid grid-cols-[62px_minmax(0,1fr)_auto] items-baseline gap-2">
                      <span className="font-mono text-muted">{clock(e.t)}</span>
                      <span className="min-w-0 truncate text-heading">
                        {REGION_LABELS[e.key]}
                        <span className="text-muted"> · {postureNoun(e.posture)}</span>
                      </span>
                      <span className="font-medium text-muted">뼈 숨김</span>
                    </div>
                    <p className="pl-[70px] text-[11px] leading-4 text-muted">{e.reason}</p>
                  </li>
                );
              const up = rank(e.to) > rank(e.from);
              return (
                <li key={e.id} className="grid grid-cols-[62px_minmax(0,1fr)_auto] items-baseline gap-2 rounded-[8px] bg-page px-2.5 py-1.5 text-[12px]">
                  <span className="font-mono text-muted">{clock(e.t)}</span>
                  <span className="min-w-0 truncate text-heading">
                    {REGION_LABELS[e.key]}
                    <span className="text-muted"> · {postureNoun(e.posture)}</span>
                  </span>
                  <span className={`font-medium ${LEVEL_COLOR[e.to]}`}>
                    {levelChange(e.to, up)}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-[12px] text-muted">부담 단계가 바뀌거나 뼈가 사라지면 여기에 시각과 이유가 남습니다.</p>
        )}
      </div>
      <p className="text-[11px] leading-5 text-muted">
        몸통·목은 REBA 각도 구간, 골반·좌골·고관절·어깨는 자세별 부담 표와 좌판 압력으로 추정합니다. 막대와 단계에는 같은 자세를
        오래 유지한 시간이 반영되고, 뼈는 시간과 상관없이 자세만으로 {SHOW_FROM} 이상인 부위에 보입니다. 자세 습관 안내용이며 의료
        진단이 아닙니다. 임계값은 데모용이라 실측으로 다시 맞춥니다.
      </p>
    </section>
  );
}

function Angle({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[9px] bg-page px-1 py-2">
      <dt className="text-[10px] text-muted">{label}</dt>
      <dd className="font-mono text-[13px] font-semibold text-heading">{value}</dd>
    </div>
  );
}
