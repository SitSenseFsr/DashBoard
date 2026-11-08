"use client";

import { CAUTION, HIGH, REGION_LABELS, RISK_KEYS, riskLevel, riskRGB, type RiskKey } from "./scene/bodyRisk";
import type { RiskSnapshot } from "./scene/SeatScene";

export type RiskLevel = ReturnType<typeof riskLevel>;

function rank(l: RiskLevel): number {
  return l === "높음" ? 2 : l === "주의" ? 1 : 0;
}

/** 부위 부담 단계가 바뀐 기록 한 줄 */
export interface RiskLogEntry {
  id: number;
  t: number;
  key: RiskKey;
  from: RiskLevel;
  to: RiskLevel;
  /** 그때 화면에 보이던 자세 이름 */
  posture: string;
}

const LOG_MAX = 100;
/** 단계를 내릴 때는 경계보다 이만큼 더 내려가야 한다(경계 근처에서 로그가 떨리지 않게) */
const HYSTERESIS = 0.04;

function levelWithHysteresis(v: number, prev: RiskLevel): RiskLevel {
  const raw = riskLevel(v);
  if (rank(raw) >= rank(prev)) return raw;
  if (prev === "높음" && v > HIGH - HYSTERESIS) return "높음";
  if (prev !== "낮음" && v > CAUTION - HYSTERESIS) return "주의";
  return raw;
}
let nextLogId = 1;

/**
 * 이전 단계와 비교해 단계가 바뀐 부위의 로그 줄을 만든다(최신이 앞).
 * prev는 호출한 쪽이 부위별 마지막 단계를 들고 있는 객체이고, 이 함수가 갱신한다.
 * React 상태 갱신 함수 안에서 부르지 않는다(개발 모드에서 두 번 불려 변화가 사라진다).
 */
export function diffRiskLevels(
  prev: Partial<Record<RiskKey, RiskLevel>>,
  snapshot: RiskSnapshot,
  posture: string,
  now: number,
): RiskLogEntry[] {
  const added: RiskLogEntry[] = [];
  for (const k of RISK_KEYS) {
    const from = prev[k] ?? "낮음";
    const to = levelWithHysteresis(snapshot.risk[k], from);
    if (to !== from) added.push({ id: nextLogId++, t: now, key: k, from, to, posture });
    prev[k] = to;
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
              : RISK_KEYS.some((k) => risk[k] >= CAUTION)
                ? "주의 이상만 뼈 표시"
                : "지금은 주의 이상 부위가 없어 뼈가 보이지 않습니다"}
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
              const up = rank(e.to) > rank(e.from);
              return (
                <li key={e.id} className="grid grid-cols-[62px_minmax(0,1fr)_auto] items-baseline gap-2 rounded-[8px] bg-page px-2.5 py-1.5 text-[12px]">
                  <span className="font-mono text-muted">{clock(e.t)}</span>
                  <span className="min-w-0 truncate text-heading">
                    {REGION_LABELS[e.key]}
                    <span className="text-muted"> · {e.posture}</span>
                  </span>
                  <span className={`font-medium ${LEVEL_COLOR[e.to]}`}>
                    {e.to === "낮음" ? "해소" : `${e.from} → ${e.to}`}
                    {up ? " ▲" : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-[12px] text-muted">부담 단계가 바뀌면 여기에 시각과 함께 남습니다.</p>
        )}
      </div>
      <p className="text-[11px] leading-5 text-muted">
        몸통·목은 REBA 각도 구간, 골반·좌골·고관절·어깨는 자세별 부담 표와 좌판 압력으로 추정합니다. 자세 습관 안내용이며 의료 진단이
        아닙니다. 임계값은 데모용이라 실측으로 다시 맞춥니다.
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
