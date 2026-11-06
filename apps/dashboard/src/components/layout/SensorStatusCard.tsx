"use client";

import { useLiveSeconds } from "@/api/live";
import { cn } from "../ui/cn";

type Dot = "green" | "amber" | "red";

const DOT_CLASS: Record<Dot, string> = {
  green: "bg-success",
  amber: "bg-warning",
  red: "bg-danger",
};

/** 사이드바 아래의 센서 연결 카드: 시리얼 상태, 포트, 프레임 속도, 데이터 출처 */
export function SensorStatusCard() {
  const { source, connection, status } = useLiveSeconds();

  let dot: Dot;
  let text: string;
  if (source === "ws" && connection !== "open") {
    dot = connection === "connecting" ? "amber" : "red";
    text = connection === "connecting" ? "서버 연결 중" : "서버 끊김";
  } else if (!status) {
    dot = "amber";
    text = "상태 대기 중";
  } else if (status.serial === "connected") {
    dot = "green";
    text = "연결됨";
  } else if (status.serial === "searching") {
    dot = "amber";
    text = "포트 찾는 중";
  } else {
    dot = "red";
    text = "연결 끊김";
  }

  const live = source === "ws";
  const fps =
    status && status.lastFrameAgoMs !== null && Number.isFinite(status.frameHz) ? status.frameHz.toFixed(1) : "—";

  return (
    <div className="rounded-[14px] bg-primary-soft p-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-bold text-heading">센서 연결</p>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider",
            live ? "bg-primary text-white" : "bg-surface text-primary",
          )}
        >
          {live ? "LIVE" : "MOCK"}
        </span>
      </div>
      <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-heading">
        <span className={cn("size-2 rounded-full", DOT_CLASS[dot])} aria-hidden />
        {text}
      </p>
      <dl className="num mt-2 space-y-1 text-[12px]">
        <div className="flex justify-between gap-2">
          <dt className="text-muted">포트</dt>
          <dd className="truncate font-medium text-body" title={status?.port ?? undefined}>
            {status?.port ?? "—"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">수신</dt>
          <dd className="font-medium text-body">{fps} fps</dd>
        </div>
      </dl>
    </div>
  );
}
