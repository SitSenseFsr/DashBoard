import type { Metadata } from "next";
import { ComingSoonCard, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "실시간 · SitSense" };

export default function Page() {
  return (
    <>
      <PageHeader title="실시간 모니터링" subtitle="현재 착석 상태, 자세, 압력 분포를 실시간으로 봅니다." />
      <ComingSoonCard />
    </>
  );
}
