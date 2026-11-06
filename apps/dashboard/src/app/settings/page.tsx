import type { Metadata } from "next";
import { ComingSoonCard, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "설정 · SitSense" };

export default function Page() {
  return (
    <>
      <PageHeader title="설정" subtitle="지속시간 Threshold, 알림 방식, 데이터 출처를 바꿉니다." />
      <ComingSoonCard />
    </>
  );
}
