"use client";

import { ChevronDown } from "lucide-react";
import { POSTURE_IDS, type PostureId } from "@/api/live/types";
import { POSTURE_COLORS, POSTURE_SHORT } from "@/lib/posture";
import type { PostureWeights } from "@/lib/postureBlend";
import { POSTURE_WORDS } from "@/lib/postureWords";
import type { ControlMode } from "./DevToolsPanel";

export interface PosturePanelProps {
  mode: ControlMode;
  /** 지금 자세. null이면 자리 비움이나 판단 전 */
  shownId: PostureId | null;
  /** shownId가 없을 때 보일 말("자리 비움", "분류 전") */
  title: string;
  meta: React.ReactNode;
  similarity: PostureWeights | null;
}

const MODE_BADGE: Record<ControlMode, string | null> = { live: null, manual: "가상 센서", pick: "자세 선택" };

/**
 * 지금 자세 카드. 처음 보는 사람도 한눈에 알도록 몸이 어떻게 됐는지 한 문장과 해 볼 동작 하나만 크게 보인다.
 * 자세 코드, 패턴 유사도, 계산 설명은 "자세히" 안에 둔다(#55).
 */
export function PosturePanel(p: PosturePanelProps) {
  const words = p.shownId ? POSTURE_WORDS[p.shownId] : null;
  const color = p.shownId ? POSTURE_COLORS[p.shownId] : "var(--color-posture-away)";
  const badge = MODE_BADGE[p.mode];
  return (
    <section className="flex flex-col gap-4 rounded-[18px] border border-card-border bg-surface px-5 py-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-medium text-muted">지금 자세</h2>
        {badge ? <span className="rounded-full bg-chip px-2.5 py-0.5 text-[11px] text-body">{badge}</span> : null}
      </div>

      <div className="flex items-start gap-3">
        <span className="mt-2 size-3 flex-none rounded-full" style={{ background: color, boxShadow: `0 0 0 6px color-mix(in srgb, ${color} 22%, transparent)` }} aria-hidden />
        <div className="min-w-0">
          <p className="text-[24px] font-bold leading-8 text-heading">{words ? words.state : p.title}</p>
          <p className="mt-1 text-[13px] text-muted">{p.meta}</p>
        </div>
      </div>

      {words && p.shownId !== "P0" ? (
        <p className="rounded-[12px] bg-surface-2 px-3.5 py-3 text-[14px] leading-6 text-body">{words.tip}</p>
      ) : null}

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] text-muted hover:text-body [&::-webkit-details-marker]:hidden">
          자세히
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex flex-col gap-3">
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
            {p.shownId ? ` 자세 코드: ${p.shownId}.` : ""}
          </p>
        </div>
      </details>
    </section>
  );
}
