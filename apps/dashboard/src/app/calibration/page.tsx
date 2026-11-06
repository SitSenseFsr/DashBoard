import type { Metadata } from "next";
import { ComingSoonCard, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Calibration · SitSense" };

export default function Page() {
  return (
    <>
      <PageHeader title="Calibration" subtitle="기준 자세를 3회 측정해 개인 기준값을 만듭니다." />
      <ComingSoonCard />
    </>
  );
}
