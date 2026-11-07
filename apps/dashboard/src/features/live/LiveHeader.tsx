import { DatePill, PageHeader } from "@/components/ui";

export function LiveHeader() {
  return <PageHeader title="실시간 모니터링" subtitle="좌판·등받이 압력 분포와 주요 지표 추이" actions={<DatePill />} />;
}
