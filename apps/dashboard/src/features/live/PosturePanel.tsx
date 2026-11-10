"use client";

import { POSTURE_IDS, type PostureId } from "@/api/live/types";
import { POSTURE_COLORS, POSTURE_SHORT } from "@/lib/posture";
import type { PostureWeights } from "@/lib/postureBlend";
import type { ControlMode } from "./DevToolsPanel";

export interface PosturePanelProps {
  mode: ControlMode;
  /** 타일에 보일 자세. null이면 "—" */
  shownId: PostureId | null;
  title: string;
  meta: React.ReactNode;
  similarity: PostureWeights | null;
}

/** 현재 자세와 패턴 유사도. 화면에서 자세 이름을 보이는 곳은 여기 하나다(좁은 화면의 3D 뷰 표시는 예외) */
export function PosturePanel(p: PosturePanelProps) {
  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface px-5 py-[18px]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-body">현재 자세 (추정)</h2>
        <span className="font-mono text-[12px] text-muted">
          {p.mode === "live" ? "실시간 센서" : p.mode === "manual" ? "가상 센서" : "자세 선택"}
        </span>
      </div>

      <div className="flex items-center gap-3.5">
        <div
          className="flex size-[52px] flex-none items-center justify-center rounded-[14px] font-mono text-[17px] font-semibold text-page"
          style={{ background: p.shownId ? POSTURE_COLORS[p.shownId] : "var(--color-posture-away)" }}
        >
          {p.shownId ?? "—"}
        </div>
        <div className="min-w-0">
          <div className="text-[26px] font-bold leading-8 text-heading">{p.title}</div>
          <div className="text-[13px] text-body">{p.meta}</div>
        </div>
      </div>

      {p.similarity ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">패턴 유사도 (참고)</span>
          {POSTURE_IDS.map((id) => {
            const v = p.similarity![id];
            return (
              <div key={id} className="grid grid-cols-[84px_minmax(0,1fr)_40px] items-center gap-2 text-[12px] text-body">
                <span>
                  <b className="font-mono font-medium text-heading">{id}</b> {POSTURE_SHORT[id]}
                </span>
                <div className="h-1.5 overflow-hidden rounded-full bg-track">
                  <span className="block h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.round(v * 100)}%`, background: POSTURE_COLORS[id] }} />
                </div>
                <b className="text-right font-mono font-medium text-heading">{Math.round(v * 100)}%</b>
              </div>
            );
          })}
        </div>
      ) : null}

      <p className="text-[12px] leading-5 text-muted">
        {p.mode === "pick"
          ? "고른 자세의 예시 압력값으로 화면을 그립니다. 실제 센서 값이 아닙니다."
          : "아바타는 기준 자세 대비 압력 변화를 자세별 변화 패턴으로 나눈 비율만큼 섞여 움직입니다. 유사도는 자세별 예시 압력과의 거리이고, 자세 분류 모델의 확률이 아닙니다."}
        {p.mode === "manual" ? " 슬라이더가 만든 가상 센서값 16개로 그립니다." : ""}
      </p>
    </section>
  );
}
