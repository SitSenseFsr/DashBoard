"use client";

import { ChevronDown } from "lucide-react";
import { type Inference, isPostureId, LEG_CROSS_IDS, type ModelClassId, POSTURE_IDS, type PostureId, type ReplayNote } from "@/api/live/types";
import { isLegCross, LEG_CROSS_COLORS, LEG_CROSS_SHORT, modelClassLabel, POSTURE_COLORS, POSTURE_SHORT } from "@/lib/posture";
import type { PostureWeights } from "@/lib/postureBlend";
import { legCrossWords, POSTURE_WORDS } from "@/lib/postureWords";
import type { ControlMode } from "./DevToolsPanel";
import type { ReplayScore } from "./replayScore";

export interface PosturePanelProps {
  mode: ControlMode;
  /** 지금 자세. null이면 자리 비움이나 판단 전 */
  shownId: PostureId | null;
  /** shownId가 없을 때 보일 말("자리 비움", "분류 전") */
  title: string;
  meta: React.ReactNode;
  similarity: PostureWeights | null;
  /** 제목 오른쪽 자리(판단 모델 고르기) */
  headerRight?: React.ReactNode;
  /** 서버 분류기가 이번 1초에 낸 판단. 학습 모델이면 자세별 확률이 있다 */
  inference?: Inference | null;
  /** 판단한 모델의 화면 이름 */
  modelName?: string | null;
  /** 측정 파일 재생 중일 때 그 1초의 참가자와 정답 자세 */
  replay?: ReplayNote | null;
  replayScore?: ReplayScore | null;
  /** 아바타가 압력 패턴 대신 서버가 확정한 자세를 따르는 중인지(설명 문장을 맞춘다) */
  avatarFollowsPosture?: boolean;
  /** 아바타가 다리를 꼬고 있는가: 1 = 오른다리 위, −1 = 왼다리 위, 0 = 안 꼼 */
  crossSide?: 1 | 0 | -1;
}

const MODE_BADGE: Record<ControlMode, string | null> = { live: null, manual: "가상 센서", pick: "자세 선택" };

/**
 * 지금 자세 카드. 처음 보는 사람도 한눈에 알도록 몸이 어떻게 됐는지 한 문장과 해 볼 동작 하나만 크게 보인다.
 * 자세 코드, 패턴 유사도, 계산 설명은 "자세히" 안에 둔다(#55).
 */
export function PosturePanel(p: PosturePanelProps) {
  const posture = p.shownId ? POSTURE_WORDS[p.shownId] : null;
  const cross = p.crossSide ? legCrossWords(p.crossSide) : null;
  // 바른 자세에서 다리만 꼬았으면 다리 꼬기를 제목으로, 다른 자세와 겹치면 제목 아래에 덧붙인다
  const crossOnly = cross !== null && (p.shownId === "P0" || p.shownId === null);
  const words = posture && crossOnly ? { ...posture, state: cross.state, tip: cross.tip } : posture;
  const color = p.shownId ? POSTURE_COLORS[p.shownId] : "var(--color-posture-away)";
  const badge = MODE_BADGE[p.mode];
  const proba = p.mode === "live" ? (p.inference?.proba ?? null) : null;
  return (
    <section className="flex flex-col gap-4 rounded-[18px] border border-card-border bg-surface px-5 py-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-medium text-muted">지금 자세</h2>
        {badge ? <span className="rounded-full bg-chip px-2.5 py-0.5 text-[11px] text-body">{badge}</span> : (p.headerRight ?? null)}
      </div>

      <div className="flex items-start gap-3">
        <span className="mt-2 size-3 flex-none rounded-full" style={{ background: color, boxShadow: `0 0 0 6px color-mix(in srgb, ${color} 22%, transparent)` }} aria-hidden />
        <div className="min-w-0">
          <p className="text-[24px] font-bold leading-8 text-heading">{words ? words.state : p.title}</p>
          {cross && !crossOnly ? <p className="mt-1 text-[14px] font-medium text-body">{cross.note}</p> : null}
          <p className="mt-1 text-[13px] text-muted">{p.meta}</p>
          {proba && p.inference ? (
            <p className="mt-1 text-[13px] text-body">
              {p.modelName ?? p.inference.modelId} 판단 · <b className="font-medium text-heading">{modelClassLabel(p.inference.prediction)}</b>{" "}
              {Math.round((proba[p.inference.prediction] ?? 0) * 100)}%
            </p>
          ) : null}
        </div>
      </div>

      {words && (p.shownId !== "P0" || crossOnly) ? (
        <p className="rounded-[12px] bg-surface-2 px-3.5 py-3 text-[14px] leading-6 text-body">{words.tip}</p>
      ) : null}

      {p.replay ? <ReplayTruth replay={p.replay} inference={p.inference ?? null} score={p.replayScore ?? null} /> : null}

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] text-muted hover:text-body [&::-webkit-details-marker]:hidden">
          자세히
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          {proba ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-muted">이번 1초의 자세별 확률{p.modelName ? ` · ${p.modelName}` : ""}</span>
              {([...POSTURE_IDS, ...LEG_CROSS_IDS] as ModelClassId[]).filter((id) => proba[id] !== undefined).map((id) => {
                const v = proba[id] ?? 0;
                return (
                  <div key={id} className="grid grid-cols-[84px_minmax(0,1fr)_40px] items-center gap-2 text-[12px] text-body">
                    <span>
                      <b className="font-mono font-medium text-heading">{id}</b> {isLegCross(id) ? LEG_CROSS_SHORT[id] : POSTURE_SHORT[id]}
                    </span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-track">
                      <span
                        className="block h-full rounded-full transition-[width] duration-200"
                        style={{ width: `${Math.round(v * 100)}%`, background: isLegCross(id) ? LEG_CROSS_COLORS[id] : POSTURE_COLORS[id] }}
                      />
                    </div>
                    <b className="text-right font-mono font-medium text-heading">{Math.round(v * 100)}%</b>
                  </div>
                );
              })}
            </div>
          ) : p.similarity ? (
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
              : proba
                ? `확률은 고른 모델이 방금 1초의 센서 값을 보고 낸 값입니다. 화면의 자세는 최근 판단 5개 중 가장 많은 것이라 확률보다 조금 늦게 바뀝니다.${p.avatarFollowsPosture ? " 아바타는 그 자세대로 움직입니다." : " 아바타는 압력 패턴으로 움직입니다."}`
                : `${p.avatarFollowsPosture && p.mode === "live" ? "아바타는 서버가 확정한 자세대로 움직입니다." : "아바타는 기준 자세 대비 압력 변화를 자세별 변화 패턴으로 나눈 비율만큼 섞여 움직입니다."} 유사도는 자세별 예시 압력과의 거리이고, 자세 분류 모델의 확률이 아닙니다.`}
            {p.mode === "manual" ? " 슬라이더가 만든 가상 센서값으로 그립니다." : ""}
            {p.shownId ? ` 자세 코드: ${p.shownId}.` : ""}
          </p>
        </div>
      </details>
    </section>
  );
}

/** 측정 파일 재생 중: 그 1초의 정답 자세와 모델 판단이 같은지, 이 참가자를 지금 모델로 몇 초 맞혔는지 */
function ReplayTruth({ replay, inference, score }: { replay: ReplayNote; inference: Inference | null; score: ReplayScore | null }) {
  const truth = isPostureId(replay.posture) ? replay.posture : null;
  const hit = truth && inference ? inference.prediction === truth : null;
  return (
    <div className="flex flex-col gap-1 rounded-[12px] border border-dashed border-card-border px-3.5 py-3 text-[13px] leading-6 text-body">
      <span className="text-[12px] text-muted">측정 파일 재생 · {replay.participant}</span>
      {truth ? (
        <span>
          측정할 때 자세는 <b className="font-medium text-heading">{POSTURE_WORDS[truth].noun}</b>
          {hit === null ? null : (
            <b className={`ml-2 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${hit ? "bg-success/15 text-success" : "bg-danger/15 text-danger"}`}>
              {hit ? "판단이 맞음" : "판단이 다름"}
            </b>
          )}
        </span>
      ) : (
        <span>다음 사람으로 넘어가는 중</span>
      )}
      {score && score.total > 0 ? (
        <span className="text-[12px] text-muted">
          이 사람·이 모델로 <b className="font-mono font-medium text-heading">{score.total}</b>초 중{" "}
          <b className="font-mono font-medium text-heading">{score.hit}</b>초 맞음 ({Math.round((score.hit / score.total) * 100)}%)
        </span>
      ) : null}
    </div>
  );
}
