"use client";

import { BellRing } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLiveSeconds } from "@/api/live";
import { POSTURE_LABELS } from "@/api/live/types";
import { formatClock } from "@/lib/posture";

const noop = () => () => {};

/**
 * 서버가 알림을 켜면(second.alert.active) 어느 화면에서든 위쪽에 띄운다(요구사항 기능 8).
 * 판단은 서버가 하고, 이 컴포넌트는 표시만 한다. 탭 제목에도 표시하고, 사용자가 허락하면 브라우저 알림도 보낸다.
 */
export function AlertToast() {
  const { lastSecond, hello } = useLiveSeconds();
  const alert = lastSecond?.alert;
  const active = alert?.active ?? false;
  const askable = useSyncExternalStore(
    noop,
    () => typeof Notification !== "undefined" && Notification.permission === "default",
    () => false,
  );
  const [asked, setAsked] = useState(false);
  const canNotify = askable && !asked;
  const wasActive = useRef(false);

  useEffect(() => {
    const base = "SitSense 대시보드";
    document.title = active ? "⚠ 자세 알림 · " + base : base;
    if (active && !wasActive.current && typeof Notification !== "undefined" && Notification.permission === "granted") {
      const label = alert?.postureId ? POSTURE_LABELS[alert.postureId] : "기준 자세 이탈";
      new Notification("SitSense 자세 알림", { body: `${label} 자세가 이어지고 있어요. 기준 자세로 돌아와 주세요.` });
    }
    wasActive.current = active;
  }, [active, alert?.postureId]);

  if (!active || !alert) return null;
  const label = alert.postureId ? POSTURE_LABELS[alert.postureId] : "기준 자세 이탈";
  const thresholdSec = Math.round((hello?.alert.thresholdMs ?? 30000) / 1000);
  const deviationMs = lastSecond?.posture?.deviationMs ?? 0;

  return (
    <div role="alert" className="sticky top-3 z-30 mb-4 flex flex-wrap items-center gap-3 rounded-[16px] border border-[#6b4a22] bg-[#2b2113] px-5 py-3.5 shadow-xl">
      <BellRing size={22} className="text-warning" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-heading">
          {hello?.user?.name ? `${hello.user.name}님, ` : ""}
          {label} 자세가 {thresholdSec}초 넘게 이어지고 있어요
        </p>
        <p className="text-[13px] text-body">
          기준 자세로 돌아오면 알림이 꺼집니다 · 이탈 {formatClock(deviationMs)}
        </p>
      </div>
      {canNotify ? (
        <button
          type="button"
          onClick={() => Notification.requestPermission().finally(() => setAsked(true))}
          className="h-9 rounded-[9px] border border-[#6b4a22] px-3 text-[12px] text-heading hover:bg-[#3a2c18]"
        >
          브라우저 알림도 받기
        </button>
      ) : null}
    </div>
  );
}
