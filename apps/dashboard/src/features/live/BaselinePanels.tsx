"use client";

import Link from "next/link";
import { useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useApi } from "@/api/rest";
import { baselineFree, modelLabel, usesBaseline } from "./ModelPicker";

/** 라이브 화면 위쪽: 지금 누구 기준으로 판정 중인지. Baseline이 없으면 판정이 꺼져 있다고 함께 알린다 */
export function ActiveProfileBadge() {
  const { source, connection, hello } = useLiveSeconds();
  if (source !== "ws" || connection !== "open" || !hello?.user) return null;
  const waiting = hello.confirm?.pending === true;
  const noBaseline = !hello.baseline;
  // 기준 자세 없이 판단하는 모델이면 기준 자세가 없어도 판정은 켜져 있다
  const freeModel = baselineFree(hello.model);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-card-border bg-surface px-5 py-3">
      <span className="text-[20px] font-bold text-heading">{hello.user.name} 기준으로 판정 중</span>
      {waiting ? (
        <span className="rounded-full bg-warning-soft px-2.5 py-1 text-[12px] text-warning">확인 대기 중 · 판정 보류</span>
      ) : noBaseline && freeModel ? (
        <span className="rounded-full bg-chip px-2.5 py-1 text-[12px] text-body">기준 자세 없이 판정 중</span>
      ) : noBaseline ? (
        <span className="rounded-full bg-warning-soft px-2.5 py-1 text-[12px] text-warning">기준 자세 없음 · 판정 꺼짐</span>
      ) : null}
    </div>
  );
}

/**
 * 서버에 붙었는데 지금 앉은 사람의 Baseline이 없으면: 판단과 알림이 꺼져 있다는 안내.
 * 기준 자세 없이 판단하는 중이면 판단은 켜져 있으니, 재면 더 정확해진다고만 알린다
 * (기준 자세에 견주는 모델이면 시험 정확도가 얼마에서 얼마로 오르는지도).
 */
export function BaselineNotice() {
  const { source, connection, hello } = useLiveSeconds();
  if (source !== "ws" || connection !== "open" || !hello?.user || hello.baseline) return null;
  if (baselineFree(hello.model)) {
    const m = hello.model;
    const before = m?.evaluationWithoutBaseline?.accuracy;
    const after = m?.evaluation?.accuracy;
    const gain =
      usesBaseline(m) && before != null && after != null && after > before
        ? ` (시험 정확도 ${Math.round(before * 100)}% → ${Math.round(after * 100)}%)`
        : "";
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-card-border bg-surface px-5 py-4">
        <div>
          <p className="text-[15px] font-semibold text-heading">기준 자세 없이 {modelLabel(hello.model)} 모델이 판단하고 있어요</p>
          <p className="mt-0.5 text-[13px] text-body">
            {usesBaseline(m)
              ? `${hello.user.name}님의 기준 자세를 재면 이 모델이 그 사람에게 맞춰져 더 정확해져요${gain}. 2분 정도 걸립니다.`
              : `${hello.user.name}님의 기준 자세를 재면 그 사람에게 맞춘 더 정확한 모델도 쓸 수 있어요. 2분 정도 걸립니다.`}
          </p>
        </div>
        <Link href="/calibration" className="flex h-10 items-center rounded-[10px] border border-card-border px-4 text-[13px] font-medium text-heading hover:bg-chip">
          기준 자세 재기
        </Link>
      </section>
    );
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#2f4a6b] bg-primary-soft px-5 py-4">
      <div>
        <p className="text-[15px] font-semibold text-heading">{hello.user.name}님의 기준 자세가 아직 없습니다</p>
        <p className="mt-0.5 text-[13px] text-body">
          기준 자세를 재기 전에는 자세 판단과 알림이 꺼져 있습니다. 2분 정도 걸립니다.
        </p>
      </div>
      <Link href="/calibration" className="flex h-10 items-center rounded-[10px] bg-primary px-4 text-[13px] font-medium text-white">
        기준 자세 재기
      </Link>
    </section>
  );
}

const LEANS = [
  { label: "왼쪽", x: -0.65, y: 0 },
  { label: "오른쪽", x: 0.65, y: 0 },
  { label: "앞", x: 0, y: -0.6 },
  { label: "뒤", x: 0, y: 0.6 },
] as const;

/**
 * posture-server를 `--source mock`으로 띄웠을 때만 보인다(개발자 도구 안). 하드웨어 없이 알림을 시험하려고
 * 합성 착석자를 한쪽으로 45초 기울이거나 잠깐 일으킨다(REST /api/mock/*).
 */
export function MockSitterControls() {
  const { source, hello } = useLiveSeconds();
  const { api } = useApi();
  const [note, setNote] = useState<string | null>(null);
  if (source !== "ws" || hello?.source !== "mock" || !api) return null;
  const run = (label: string, fn: () => Promise<void>) => {
    fn().then(
      () => setNote(label),
      (e: Error) => setNote(e.message),
    );
  };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-body">샘플 착석자 조작</h3>
        <span className="text-[12px] text-muted">서버 mock 소스 전용</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {LEANS.map((l) => (
          <button
            key={l.label}
            type="button"
            onClick={() => run(`${l.label}으로 45초 기울이는 중`, () => api.mockLean(l.x, l.y, 45))}
            className="h-9 rounded-[9px] border border-card-border text-[13px] text-heading hover:bg-chip"
          >
            {l.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => run("6초 동안 일어남", () => api.mockStand(6))}
        className="h-9 rounded-[9px] border border-card-border text-[13px] text-body hover:text-heading"
      >
        잠깐 일어나기
      </button>
      <p className="text-[12px] text-muted">{note ?? "기울인 채 알림 시간(기본 30초)이 지나면 알림이 뜹니다."}</p>
    </div>
  );
}
