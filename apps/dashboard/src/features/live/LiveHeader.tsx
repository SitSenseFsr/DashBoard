"use client";

import { useLiveSeconds } from "@/api/live";
import { DatePill, Highlight, PageHeader } from "@/components/ui";
import { currentStateDurationMs } from "@/lib/accumulate";
import { finite, formatDuration } from "@/lib/posture";

export function LiveHeader() {
  const { lastSecond, session } = useLiveSeconds();
  const alerts = <Highlight>{session.alertCount}회</Highlight>;

  let subtitle: React.ReactNode;
  if (!lastSecond) {
    subtitle = "실시간 데이터를 기다리는 중입니다.";
  } else if (!lastSecond.seated) {
    subtitle = (
      <>
        현재 <Highlight>자리 비움</Highlight> · 비운 지{" "}
        <Highlight>{formatDuration(currentStateDurationMs(session))}</Highlight> · 오늘 알림 {alerts}
      </>
    );
  } else {
    const posture = lastSecond.posture;
    const deviation = finite(posture?.deviationMs);
    const [what, ms] = !posture
      ? ["자세 분류 준비 중 · 착석", currentStateDurationMs(session)]
      : posture.id === "P0"
        ? ["기준 자세 유지", currentStateDurationMs(session)]
        : [`${posture.label} 지속`, deviation];
    subtitle = (
      <>
        현재 <Highlight>착석 중</Highlight> · {what} <Highlight>{formatDuration(ms)}</Highlight> · 오늘
        알림 {alerts}
      </>
    );
  }

  return <PageHeader title="실시간 모니터링" subtitle={subtitle} actions={<DatePill />} />;
}
