import type { Metadata } from "next";
import type { ReactNode } from "react";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { LiveProvider } from "@/api/live";
import { AppShell } from "@/components/layout";
import { AlertToast } from "@/features/shell/AlertToast";
import { AppHeader } from "@/features/shell/AppHeader";

export const metadata: Metadata = {
  title: "SitSense 대시보드",
  description: "좌판 압력 센서 기반 착석 자세 모니터링",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        <LiveProvider>
          <AppShell>
            <AppHeader />
            <AlertToast />
            {children}
          </AppShell>
        </LiveProvider>
      </body>
    </html>
  );
}
