"use client";

import { Armchair, BellRing, Scale, Timer } from "lucide-react";
import { useMemo } from "react";
import { useLiveSeconds } from "@/api/live";
import { Badge, StatCard } from "@/components/ui";
import { currentStateDurationMs } from "@/lib/accumulate";
import {
  AWAY_COLOR,
  finite,
  formatClock,
  formatTimeOfDay,
  postureColor,
  postureLabel,
} from "@/lib/posture";
import { colors, type Tone } from "@/lib/theme";
import { deviationState, lastN, leftPercent } from "./derived";

const TREND_SECONDS = 60;

export function LiveStatCards() {
  const { lastSecond, seconds, session, hello } = useLiveSeconds();
  const recent = useMemo(() => lastN(seconds, TREND_SECONDS), [seconds]);
  const trends = useMemo(
    () => ({
      total: recent.map((s) => finite(s.total)),
      deviation: recent.map((s) => finite(s.posture?.deviationMs) / 1000),
      leftRight: recent.map((s) => (s.seated ? finite(s.balance.leftRight) * 100 : null)),
    }),
    [recent],
  );

  const seated = lastSecond?.seated === true;
  const posture = lastSecond?.posture ?? null;
  const dev = deviationState(lastSecond);
  const thresholdS = Math.round((hello?.alert.thresholdMs ?? 30_000) / 1000);

  // (a) 현재 자세
  let postureValue = "—";
  let postureBadge = <Badge>대기</Badge>;
  if (lastSecond && !seated) {
    postureValue = "자리 비움";
    postureBadge = <Badge dotColor={AWAY_COLOR}>미착석</Badge>;
  } else if (lastSecond && !posture) {
    postureValue = "분류 준비 중";
    postureBadge = <Badge>—</Badge>;
  } else if (posture) {
    postureValue = postureLabel(posture.id);
    postureBadge = <Badge dotColor={postureColor(posture.id)}>{posture.id}</Badge>;
  }

  // (b) 자세 지속시간
  const deviating = seated && posture !== null && posture.id !== "P0" && finite(posture.deviationMs) > 0;
  const durationMs = deviating ? finite(posture!.deviationMs) : currentStateDurationMs(session);
  const durationTone: Tone =
    !lastSecond || !seated || !posture ? "neutral" : dev === "alert" ? "danger" : dev === "long" ? "warning" : deviating ? "primary" : "success";
  const durationBadge = !lastSecond ? (
    <Badge>대기</Badge>
  ) : !seated ? (
    <Badge>자리 비움</Badge>
  ) : !posture ? (
    <Badge>분류 전</Badge>
  ) : dev === "alert" ? (
    <Badge tone="danger">알림 중</Badge>
  ) : dev === "long" ? (
    <Badge tone="warning">이탈 15초+</Badge>
  ) : deviating ? (
    <Badge tone="primary">이탈 중</Badge>
  ) : (
    <Badge tone="success">기준 자세</Badge>
  );
  const durationLabel = deviating
    ? `자세 지속시간 · ${posture!.label}`
    : !lastSecond
      ? "자세 지속시간"
      : !seated
      ? "자리 비운 시간"
      : posture
        ? "자세 지속시간"
        : "착석 시간";

  // (c) 좌우 압력 비율
  const left = seated ? leftPercent(lastSecond?.balance.leftRight) : null;
  const right = left === null ? null : 100 - left;
  const diff = left === null || right === null ? null : Math.abs(left - right);

  // (d) 알림 상태
  const alert = lastSecond?.alert ?? null;
  const alertView: { value: string; tone: Tone } = !lastSecond
    ? { value: "—", tone: "neutral" }
    : alert === null
      ? { value: "대기", tone: "neutral" }
      : alert.active
        ? { value: "알림", tone: "danger" }
        : dev !== "none"
          ? { value: "주의", tone: "warning" }
          : { value: "정상", tone: "success" };

  return (
    <div className="mb-6 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        icon={Armchair}
        tone="primary"
        label="현재 자세"
        value={postureValue}
        badge={postureBadge}
        trend={trends.total}
        trendColor={colors.primary}
        trendDomain={[0, Math.max(1, ...trends.total) * 1.15]}
      />
      <StatCard
        icon={Timer}
        tone={durationTone}
        label={durationLabel}
        value={lastSecond ? formatClock(durationMs) : "—"}
        unit="분:초"
        badge={durationBadge}
        trend={trends.deviation}
        trendDomain={[0, Math.max(thresholdS, ...trends.deviation)]}
      />
      <StatCard
        icon={Scale}
        tone="violet"
        label="좌우 압력 비율"
        value={
          left === null ? (
            "—"
          ) : (
            <>
              <span className="text-[16px] font-bold text-muted">L</span> {left} : {right}{" "}
              <span className="text-[16px] font-bold text-muted">R</span>
            </>
          )
        }
        badge={diff === null ? <Badge>—</Badge> : <Badge tone={diff > 10 ? "warning" : "neutral"}>{diff <= 4 ? "안정" : `차이 ${diff}%p`}</Badge>}
        trend={trends.leftRight}
        trendDomain={[-60, 60]}
      >
        <BalanceBar left={left} />
      </StatCard>
      <StatCard
        icon={BellRing}
        tone={alertView.tone}
        label="알림 상태"
        value={alertView.value}
        badge={<Badge tone={session.alertCount > 0 ? "danger" : "neutral"}>오늘 {session.alertCount}회</Badge>}
      >
        <div className="mt-auto pt-3 text-[12px] leading-5 text-muted">
          {alert?.active && alert.sinceMs !== null ? (
            <p className="font-medium text-body">
              {formatTimeOfDay(alert.sinceMs)}부터 · {postureLabel(alert.postureId)}
            </p>
          ) : alert === null && lastSecond ? (
            <p className="font-medium text-body">알림 판단 준비 중</p>
          ) : null}
          <p>기준 자세 이탈 {thresholdS}초 이상이면 알림</p>
        </div>
      </StatCard>
    </div>
  );
}

/** 좌우 비율 두 색 막대. 2px 간격으로 나눈다 */
function BalanceBar({ left }: { left: number | null }) {
  const l = left ?? 50;
  return (
    <div className="mt-2 flex h-1.5 w-full gap-0.5" aria-hidden>
      <span
        className="h-full rounded-l-full transition-[width] duration-500"
        style={{ width: `${l}%`, backgroundColor: left === null ? colors.grid : "#8B5CF6" }}
      />
      <span
        className="h-full flex-1 rounded-r-full"
        style={{ backgroundColor: left === null ? colors.grid : "#DDD6FE" }}
      />
    </div>
  );
}
