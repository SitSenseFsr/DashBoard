"use client";

import { useLiveSeconds } from "@/api/live";
import { Badge, Card, CardHeader } from "@/components/ui";
import { postureColor, postureLabel, type PostureId } from "@/lib/posture";
import { colors } from "@/lib/theme";
import { deviationState } from "./derived";

/**
 * 자세별 그림 파라미터.
 * lean: 상체 앞뒤 각도(도, +가 앞), slide: 골반이 앞으로 미끄러진 정도, curve: 등 굽음,
 * nod: 고개 숙임(도), tilt: 좌우 기울기(도, −가 왼쪽)
 */
interface Pose {
  lean: number;
  slide: number;
  curve: number;
  nod: number;
  tilt: number;
}

const UPRIGHT: Pose = { lean: -6, slide: 0, curve: 0, nod: 0, tilt: 0 };

const POSES: Record<PostureId, Pose> = {
  P0: UPRIGHT,
  P1: { lean: 26, slide: 4, curve: 4, nod: 8, tilt: 0 },
  P2: { lean: -26, slide: 0, curve: 0, nod: -4, tilt: 0 },
  P3: { ...UPRIGHT, tilt: -14 },
  P4: { ...UPRIGHT, tilt: 14 },
  P5: { lean: -14, slide: 16, curve: -16, nod: 24, tilt: 0 },
};

const DESCRIPTIONS: Record<PostureId, string> = {
  P0: "바른 자세를 유지하고 있습니다",
  P1: "상체가 앞으로 숙여졌습니다",
  P2: "등받이에 깊게 기대 있습니다",
  P3: "몸이 왼쪽으로 기울었습니다",
  P4: "몸이 오른쪽으로 기울었습니다",
  P5: "허리가 등받이에서 떨어지고 등이 굽었습니다",
};

const rad = (deg: number) => (deg * Math.PI) / 180;
const f = (n: number) => n.toFixed(1);

/** 현재 자세를 뒤에서 본 모습(좌우)과 옆에서 본 모습(앞뒤)으로 그린다. 자세 판단은 서버 값을 그대로 쓴다 */
export function PostureFigureCard() {
  const { lastSecond } = useLiveSeconds();
  const seated = lastSecond?.seated === true;
  const id = seated ? (lastSecond?.posture?.id ?? null) : null;
  const pose = id ? POSES[id] : UPRIGHT;
  const tint = id && id !== "P0" ? postureColor(id) : null;
  const dev = deviationState(lastSecond);
  const ring = dev === "alert" ? colors.danger : dev === "none" ? undefined : colors.warning;

  const badge = !lastSecond ? (
    <Badge>대기</Badge>
  ) : !seated ? (
    <Badge>미착석</Badge>
  ) : !id ? (
    <Badge>분류 전</Badge>
  ) : (
    <Badge dotColor={postureColor(id)}>{id}</Badge>
  );

  return (
    <Card className="flex h-full flex-col" style={ring ? { borderColor: ring, boxShadow: `inset 0 0 0 1px ${ring}` } : undefined}>
      <CardHeader title="현재 자세" subtitle="자세 시각화" action={badge} />
      <div className="grid grid-cols-[4fr_5fr] items-end gap-2 rounded-xl bg-page px-2.5 pt-3.5 pb-2">
        <figure className="m-0 min-w-0 text-center">
          <BackView pose={pose} seated={seated} tint={tint} />
          <figcaption className="mt-1 text-[11px] text-muted">뒤에서 (좌우 기울기)</figcaption>
        </figure>
        <figure className="m-0 min-w-0 text-center">
          <SideView pose={pose} seated={seated} tint={tint} />
          <figcaption className="mt-1 text-[11px] text-muted">옆에서 (앞뒤 기울기)</figcaption>
        </figure>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[18px] font-extrabold leading-7 text-heading">
          {!lastSecond ? "—" : !seated ? postureLabel(null) : id ? postureLabel(id) : "분류 준비 중"}
        </p>
        <p className="text-[13px] text-body">
          {!seated ? "의자에 앉으면 자세를 표시합니다" : id ? DESCRIPTIONS[id] : "예측을 모으는 중입니다"}
        </p>
      </div>
    </Card>
  );
}

interface ViewProps {
  pose: Pose;
  seated: boolean;
  /** 이탈 자세일 때 상체 색. 기준 자세면 null */
  tint: string | null;
}

/** 옆에서 본 모습. 상체 각도, 골반 위치, 등 굽음, 고개 각도를 바꾼다 */
function SideView({ pose, seated, tint }: ViewProps) {
  const body = tint ?? colors.figureBody;
  const A = rad(pose.lean);
  const hx = 62 + pose.slide;
  const hy = 144;
  const tx = hx + 60 * Math.sin(A);
  const ty = hy - 60 * Math.cos(A);
  const cx = (hx + tx) / 2 - pose.curve * Math.cos(A);
  const cy = (hy + ty) / 2 - pose.curve * Math.sin(A);
  const q = (t: number, a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t * t * c;
  const sx = q(0.82, hx, cx, tx);
  const sy = q(0.82, hy, cy, ty);
  const N = rad(pose.lean + pose.nod);

  return (
    <svg viewBox="0 0 170 215" className="block h-auto max-h-[220px] w-full" role="img" aria-label="옆에서 본 자세">
      <g fill={colors.figureChair}>
        <rect x="39" y="58" width="9" height="96" rx="4.5" transform="rotate(-8 43 152)" />
        <rect x="28" y="150" width="104" height="10" rx="5" />
        <rect x="79" y="160" width="6" height="30" />
        <rect x="48" y="190" width="68" height="5" rx="2.5" />
        <circle cx="52" cy="201" r="4.5" />
        <circle cx="112" cy="201" r="4.5" />
      </g>
      {seated ? (
        <>
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M${f(hx)},${hy} L124,${hy}`} stroke={colors.figureBody} strokeWidth="20" />
            <path d={`M124,${hy + 2} L128,196`} stroke={colors.figureBody} strokeWidth="15" />
            <path d="M128,201 L146,201" stroke={colors.figureBody} strokeWidth="8" />
            <path d={`M${f(hx)},${hy} Q${f(cx)},${f(cy)} ${f(tx)},${f(ty)}`} stroke={body} strokeOpacity={tint ? 0.8 : 1} strokeWidth="28" />
            <path d={`M${f(sx)},${f(sy)} L${f(sx + 14)},${f(sy + 28)} L${f(sx + 38)},${f(sy + 26)}`} stroke={colors.figureLimb} strokeWidth="9" />
          </g>
          <circle cx={f(tx + 21 * Math.sin(N))} cy={f(ty - 21 * Math.cos(N))} r="15" fill={body} fillOpacity={tint ? 0.8 : 1} />
        </>
      ) : null}
    </svg>
  );
}

/** 뒤에서 본 모습. 상체를 골반 기준으로 좌우로 기울인다 */
function BackView({ pose, seated, tint }: ViewProps) {
  const body = tint ?? colors.figureBody;
  const opacity = tint ? 0.8 : 1;

  return (
    <svg viewBox="0 0 140 215" className="block h-auto max-h-[220px] w-full" role="img" aria-label="뒤에서 본 자세">
      <g fill={colors.figureChair}>
        <rect x="30" y="148" width="80" height="10" rx="5" />
        <rect x="67" y="158" width="6" height="32" />
        <rect x="40" y="190" width="60" height="5" rx="2.5" />
        <circle cx="44" cy="201" r="4.5" />
        <circle cx="96" cy="201" r="4.5" />
      </g>
      {seated ? (
        <>
          <path d="M57,156 L55,200 M83,156 L85,200" stroke={colors.figureBody} strokeWidth="13" strokeLinecap="round" />
          <ellipse cx="70" cy="148" rx="29" ry="11" fill={colors.figureBody} />
          <g transform={`rotate(${pose.tilt} 70 148)`}>
            <path d="M44,98 L38,144 M96,98 L102,144" stroke={colors.figureLimb} strokeWidth="9" strokeLinecap="round" />
            <g fill={body} opacity={opacity}>
              <rect x="48" y="86" width="44" height="64" rx="20" />
              <rect x="40" y="86" width="60" height="22" rx="11" />
              <circle cx="70" cy="65" r="15" />
            </g>
          </g>
        </>
      ) : null}
      <rect x="38" y="62" width="64" height="82" rx="12" fill={colors.figureChair} fillOpacity="0.28" stroke={colors.figureChair} strokeWidth="3" />
    </svg>
  );
}
