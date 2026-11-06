import type { Metadata } from "next";
import { ComingSoonCard, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "기록 · SitSense" };

export default function Page() {
  return (
    <>
      <PageHeader title="기록" subtitle="자세별 누적시간과 주요 지표의 시계열을 날짜별로 봅니다." />
      <ComingSoonCard />
    </>
  );
}
