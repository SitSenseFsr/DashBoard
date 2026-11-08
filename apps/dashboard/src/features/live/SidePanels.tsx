"use client";

import type { ReactNode } from "react";
import { useLiveSeconds } from "@/api/live";
import { POSTURE_LABELS, type Balance, type CenterOfPressure, type PostureId, type SensorGrid } from "@/api/live/types";
import { HeatLegend, SeatHeatmap } from "@/components/charts";

function Panel({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface px-5 py-[18px] ${className ?? ""}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">{title}</h2>
        {aside ? <span className="font-mono text-[12px] text-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** 기준 자세 이탈 알림 상태. override가 있으면(리플레이) 그 값을 보인다 */
export function AlertPanel({ override }: { override?: { active: boolean; postureId: PostureId | null } | null }) {
  const { lastSecond, hello } = useLiveSeconds();
  const alert = override !== undefined ? override : (lastSecond?.alert ?? null);
  const thresholdSec = Math.round((hello?.alert.thresholdMs ?? 30000) / 1000);
  const on = alert?.active ?? false;
  const label = alert?.postureId ? POSTURE_LABELS[alert.postureId] : "이탈";
  return (
    <section
      aria-live="polite"
      className={`flex items-center gap-3.5 rounded-[18px] border px-5 py-[18px] ${
        on ? "border-[#5a4426] bg-warning-soft" : "border-[#24402f] bg-success-soft"
      }`}
    >
      {on ? (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-warning)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 3l9.5 17h-19z" />
          <path d="M12 10v4" />
          <path d="M12 17.5v.01" />
        </svg>
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12.5l2.7 2.7L16 10" />
        </svg>
      )}
      <div>
        <div className="text-[15px] font-semibold text-heading">
          {on ? "기준 자세 이탈 · 알림 발송됨" : alert ? "기준 자세 유지 중" : "알림 판단 대기"}
        </div>
        <div className="text-[13px] text-body">
          {on
            ? `${label} 자세가 ${thresholdSec}초 이상 이어져 알림을 보냈습니다`
            : `이탈이 ${thresholdSec}초 이상 이어지면 알림을 보냅니다`}
        </div>
      </div>
    </section>
  );
}

const signed = (x: number) => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + Math.abs(x).toFixed(2);

function Bar({ value }: { value: number }) {
  // value는 -1~1. 오른쪽이 양수. ±0.5에서 막대가 끝까지 찬다
  const v = Number.isFinite(value) ? value : 0;
  const pct = Math.min(50, (Math.abs(v) / 0.5) * 50);
  return (
    <div className="relative h-2 rounded-full bg-track" aria-hidden>
      <span className="absolute -top-[3px] left-1/2 -ml-px h-3.5 w-0.5 bg-[#5a6068]" />
      <span
        className="absolute top-0 h-2 rounded-full bg-heading transition-[left,width] duration-500"
        style={{ left: `${v >= 0 ? 50 : 50 - pct}%`, width: `${pct}%` }}
      />
    </div>
  );
}

/** 좌우(f1)·앞뒤(f2) 균형 */
export function BalancePanel({ balance }: { balance: Balance | null }) {
  const f1 = balance?.leftRight ?? 0;
  const f2 = balance?.frontBack ?? 0;
  return (
    <Panel title="균형 지표">
      <Row label="f1 좌우 차이" value={signed(f1)} />
      <Bar value={-f1} />
      <Ends left="좌측 쏠림" right="우측 쏠림" />
      <Row label="f2 전후 차이" value={signed(f2)} />
      <Bar value={f2} />
      <Ends left="뒤 쏠림" right="앞 쏠림" />
    </Panel>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[12px] text-muted">{label}</span>
      <b className="font-mono text-[15px] font-semibold text-heading">{value}</b>
    </div>
  );
}

function Ends({ left, right }: { left: string; right: string }) {
  return (
    <div className="-mt-2 flex justify-between text-[11px] text-muted">
      <span>{left}</span>
      <span>{right}</span>
    </div>
  );
}

/** 위에서 본 좌판 압력: 센서 16개 값을 Barnes 24×24로 채운 지도와 압력 중심 */
export function PressureMapPanel({ grid, norm, cop }: { grid: SensorGrid; norm: readonly number[] | null; cop: CenterOfPressure | null }) {
  return (
    <Panel title="압력 분포" aside="위에서 본 모습">
      <SeatHeatmap grid={grid} norm={norm} mode="interp" cop={cop} />
      <div className="flex items-center justify-between gap-2">
        <HeatLegend />
        <span className="text-[11px] text-muted">센서 16개 값으로 칸 사이를 채운 추정치</span>
      </div>
    </Panel>
  );
}
