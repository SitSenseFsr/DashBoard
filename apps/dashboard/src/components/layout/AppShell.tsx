import type { ReactNode } from "react";

/** 본문(최대 1440px). 사이드바와 위쪽 바 없이 한 화면만 둔다 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <main className="mx-auto w-full max-w-[1440px] px-4 pb-10 pt-6 sm:px-6">{children}</main>
    </div>
  );
}
