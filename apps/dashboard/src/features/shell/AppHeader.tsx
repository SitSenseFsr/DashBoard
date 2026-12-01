"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { ProfileMenu } from "./ProfileMenu";
import { SeatConfirmBanner } from "./SeatConfirmBanner";

const NAV = [
  { href: "/", label: "실시간" },
  { href: "/calibration", label: "기준 자세" },
  { href: "/model", label: "분류 모델" },
  { href: "/record", label: "데이터 수집" },
  { href: "/settings", label: "설정" },
] as const;

/** 모든 화면 위쪽: 브랜드, 화면 이동, 지금 앉은 사용자, 연결 상태 */
export function AppHeader() {
  const pathname = usePathname();
  const { source, connection, hello, status } = useLiveSeconds();
  const [profileOpen, setProfileOpen] = useState(false);
  const serial = status?.serial;
  const [dot, text] =
    source === "ws" && connection !== "open"
      ? ["var(--color-warning)", "서버 연결 중"]
      : serial === "connected"
        ? ["var(--color-success)", hello?.source === "mock" ? "샘플 센서 연결됨" : hello?.source === "replay" ? "측정 파일 재생 중" : "ESP32 연결됨"]
        : serial === "searching"
          ? ["var(--color-warning)", "ESP32 찾는 중"]
          : serial === "disconnected"
            ? ["var(--color-danger)", "ESP32 연결 끊김"]
            : ["var(--color-muted)", "연결 확인 중"];

  return (
    <>
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-5">
        <Link href="/" aria-label="SitSense 처음 화면" className="rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-heading">
          <Logo />
        </Link>
        <nav aria-label="화면" className="flex gap-1 rounded-[12px] border border-card-border bg-surface p-1">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className="rounded-[8px] px-3.5 py-1.5 text-[13px] font-medium text-body hover:text-heading aria-[current=page]:bg-chip aria-[current=page]:text-heading"
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip>
          <span className="size-2 rounded-full" style={{ background: dot }} />
          {text}
        </Chip>
        {source === "mock" ? <Chip>브라우저 샘플 데이터</Chip> : null}
        <ProfileMenu open={profileOpen} onOpenChange={setProfileOpen} />
      </div>
    </header>
    <SeatConfirmBanner onOther={() => setProfileOpen(true)} />
    </>
  );
}

export function Chip({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-[34px] items-center gap-2 rounded-full border border-card-border bg-surface px-3.5 text-[13px] text-body">
      {children}
    </div>
  );
}
