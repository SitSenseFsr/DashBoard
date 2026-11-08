"use client";

import { useLiveSeconds } from "@/api/live";

/** 브랜드, 제목, 연결 상태 칩 */
export function LiveHeader() {
  const { source, connection, hello, status } = useLiveSeconds();
  const serial = status?.serial;
  const [dot, text] =
    source === "ws" && connection !== "open"
      ? ["var(--color-warning)", "서버 연결 중"]
      : serial === "connected"
        ? ["var(--color-success)", "ESP32 연결됨"]
        : serial === "searching"
          ? ["var(--color-warning)", "ESP32 찾는 중"]
          : serial === "disconnected"
            ? ["var(--color-danger)", "ESP32 연결 끊김"]
            : ["var(--color-muted)", "연결 확인 중"];
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <div className="font-mono text-[12px] font-semibold tracking-[0.1em] text-body">SITSENSE</div>
        <h1 className="text-[22px] font-bold text-heading">실시간 착석 모니터링</h1>
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip>
          <span className="size-2 rounded-full" style={{ background: dot }} />
          {text}
        </Chip>
        <Chip>
          좌판 FSR {hello?.channelCount ?? 16}채널 · {hello?.frameHz ?? 20} Hz · 1초 중앙값
        </Chip>
        {source === "mock" || hello?.source === "mock" ? <Chip>샘플 데이터</Chip> : null}
      </div>
    </header>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-[34px] items-center gap-2 rounded-full border border-card-border bg-surface px-3.5 text-[13px] text-body">
      {children}
    </div>
  );
}
