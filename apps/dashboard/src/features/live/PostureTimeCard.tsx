"use client";

import { useLiveSeconds } from "@/api/live";
import { DonutChart, type DonutSegment } from "@/components/charts";
import { Card, CardHeader } from "@/components/ui";
import { bucketShares, type PostureBucket } from "@/lib/accumulate";
import { AWAY_COLOR, AWAY_LABEL, POSTURE_COLORS, POSTURE_LABELS, formatDuration, formatDurationCompact } from "@/lib/posture";

const UNCLASSIFIED_COLOR = "#94A3B8";

function bucketLabel(key: PostureBucket) {
  if (key === "away") return AWAY_LABEL;
  if (key === "unclassified") return "분류 전";
  return POSTURE_LABELS[key];
}

function bucketColor(key: PostureBucket) {
  if (key === "away") return AWAY_COLOR;
  if (key === "unclassified") return UNCLASSIFIED_COLOR;
  return POSTURE_COLORS[key];
}

/** 이 세션의 자세별 누적시간. 1초마다 받은 second의 자세를 센다 */
export function PostureTimeCard() {
  const { session } = useLiveSeconds();
  const segments: DonutSegment[] = bucketShares(session).map((b) => ({
    key: b.key,
    label: bucketLabel(b.key),
    value: b.seconds,
    color: bucketColor(b.key),
  }));
  const seatedMin = Math.floor(session.seatedSeconds / 60);

  return (
    <Card className="h-full">
      <CardHeader
        title="자세별 누적시간"
        subtitle={session.totalSeconds > 0 ? `이번 세션 ${formatDuration(session.totalSeconds * 1000)}` : "이번 세션"}
      />
      <DonutChart
        segments={segments}
        centerValue={String(seatedMin)}
        centerUnit="분"
        centerLabel="총 시간"
        formatValue={(s) => formatDurationCompact(s * 1000)}
      />
    </Card>
  );
}
