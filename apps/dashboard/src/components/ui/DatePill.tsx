"use client";

import { Calendar } from "lucide-react";
import { useSyncExternalStore } from "react";
import { formatKoreanDate } from "@/lib/posture";

function subscribe(onChange: () => void) {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
}
const getToday = () => formatKoreanDate(new Date());
const getServerToday = () => "";

/** 오늘 날짜 알약("2026년 11월 6일 (목)"). 날짜는 브라우저 시계를 따른다 */
export function DatePill() {
  const today = useSyncExternalStore(subscribe, getToday, getServerToday);
  return (
    <span className="num inline-flex h-10 items-center gap-2 rounded-full border border-card-border bg-surface px-4 text-[13px] font-medium text-heading shadow-[var(--shadow-card)]">
      <Calendar size={16} className="text-primary" aria-hidden />
      {today || " "}
    </span>
  );
}
