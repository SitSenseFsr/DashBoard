"use client";

import { REGION_LABELS, RISK_KEYS, riskLevel, riskRGB } from "./scene/bodyRisk";
import type { RiskSnapshot } from "./scene/SeatScene";

const signedDeg = (x: number) => (x > 0.5 ? "+" : x < -0.5 ? "−" : "") + Math.abs(x).toFixed(0) + "°";

/** 부위 부담 보기가 켜져 있을 때 오른쪽에 보이는 부위별 점수와 자세 각도(#33) */
export function BodyRiskPanel({ snapshot }: { snapshot: RiskSnapshot }) {
  const { risk, angles, anatomy } = snapshot;
  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-[#6b4a22] bg-surface px-5 py-[18px]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">부위 부담 (추정)</h2>
        <span className="text-[12px] text-muted">
          {anatomy === "loading" ? "골격 불러오는 중" : anatomy === "error" ? "골격 없이 피부 색만" : "주의 이상만 뼈 표시"}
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
