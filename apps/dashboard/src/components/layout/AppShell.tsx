import type { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

/** 사이드바 + 위쪽 바 + 본문(최대 1280px) */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <Sidebar />
      <div className="pl-[var(--width-sidebar)]">
        <TopBar />
        <main className="mx-auto w-full max-w-[1336px] p-7">{children}</main>
      </div>
    </div>
  );
}
