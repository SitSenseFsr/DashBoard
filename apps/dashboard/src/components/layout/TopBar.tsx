"use client";

import { Bell, CircleHelp, Plus, Search } from "lucide-react";
import { useLiveSeconds } from "@/api/live";
import { ButtonLink } from "../ui/Button";

const iconButton =
  "relative inline-flex size-10 items-center justify-center rounded-[10px] text-body transition-colors hover:bg-primary-soft hover:text-heading";

export function TopBar() {
  const { lastSecond } = useLiveSeconds();
  const alertActive = lastSecond?.alert?.active === true;

  return (
    <div className="sticky top-0 z-10 border-b border-sidebar-border bg-surface">
      <div className="mx-auto flex h-[68px] max-w-[1336px] items-center gap-4 px-7">
        <label className="relative flex max-w-[380px] flex-1 items-center">
          <Search size={16} className="pointer-events-none absolute left-3.5 text-muted" aria-hidden />
          <input
            type="search"
            placeholder="센서, 자세, 날짜 검색…"
            aria-label="검색(준비 중)"
            className="h-10 w-full rounded-[10px] border border-card-border bg-page pl-10 pr-3 text-[13px] text-heading placeholder:text-muted focus:border-primary focus:outline-none"
          />
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" className={iconButton} aria-label={alertActive ? "알림(활성)" : "알림"}>
            <Bell size={19} aria-hidden />
            {alertActive ? (
              <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-danger ring-2 ring-white" />
            ) : null}
          </button>
          <button type="button" className={iconButton} aria-label="도움말">
            <CircleHelp size={19} aria-hidden />
          </button>
          <ButtonLink href="/calibration" className="ml-2">
            <Plus size={16} strokeWidth={2.5} aria-hidden />
            Calibration 시작
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
