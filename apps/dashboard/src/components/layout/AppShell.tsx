import type { ReactNode } from "react";

/** 본문(최대 1280px). 사이드바와 위쪽 바 없이 한 화면만 둔다 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <main className="mx-auto w-full max-w-[1336px] p-7">{children}</main>
    </div>
  );
}
