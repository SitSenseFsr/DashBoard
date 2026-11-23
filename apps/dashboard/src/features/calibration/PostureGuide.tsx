"use client";

import { useState } from "react";
import { PrimaryButton, Section } from "@/features/shell/Section";

/**
 * 단계 문구는 나중에 바뀔 수 있으니 한 곳에 모은다. cls는 globals.css의 .guide-fig 애니메이션 단계.
 * 지금은 좌판 센서만 있고 등받이 센서가 없다. 등받이에 기대면 그만큼 무게가 좌판에서 빠져 기준이 흔들리므로,
 * 기대는 동작을 안내하지 않고 허리를 세워 앉는 자세를 기준으로 삼는다. 등받이 센서가 연결되면 2단계를 다시 정한다.
 */
const STEPS = [
  { cls: "s1", title: "엉덩이를 의자 안쪽까지 넣어 주세요", desc: "좌판 뒤쪽까지 들어가 양쪽 엉덩이가 고르게 닿게 앉아 주세요.", label: "엉덩이를 좌판 안쪽으로 밀어 앉는 모습" },
  { cls: "s2", title: "허리를 곧게 세워 주세요", desc: "등받이에 기대지 않고 허리를 펴서 상체를 세워 주세요. 지금은 좌판 센서로만 재기 때문에 기대면 무게가 빠져요.", label: "등받이에 기대지 않고 허리를 펴 상체를 세우는 모습" },
  { cls: "s3", title: "발바닥은 바닥에, 무릎은 90°", desc: "두 발을 바닥에 평평하게 두고 무릎이 직각이 되도록 해 주세요. 다리를 꼬지 않습니다.", label: "발을 바닥에 내려 무릎을 직각으로 맞추는 모습" },
  { cls: "s4", title: "어깨 힘을 빼고 정면을 봐 주세요", desc: "턱을 살짝 당겨 귀, 어깨, 골반이 일직선이 되게 해 주세요.", label: "고개를 들어 귀, 어깨, 골반을 일직선으로 맞추는 모습" },
] as const;

const BLUE = "var(--color-primary)";
const PERSON = "var(--color-heading)";
const ARM = "var(--color-body)";
const CHAIR = "#4a5058";
const CHAIR_DARK = "#3a3f45";

/**
 * 기준 자세 측정 전 앉는 방법 안내: 옆모습 그림이 단계마다 움직이는 4단계 가이드.
 * 마지막 단계의 버튼이 실제 측정을 시작한다(측정 절차 자체는 바꾸지 않는다).
 */
export function PostureGuide({ onStart, startLabel, startDisabled }: { onStart: () => void; startLabel: string; startDisabled: boolean }) {
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <Section title="이렇게 앉아 주세요" aside={`${step + 1} / ${STEPS.length}`}>
      <div className="flex gap-1.5" aria-hidden>
        {STEPS.map((_, i) => (
          <span key={i} className="h-1 flex-1 rounded-full" style={{ background: i <= step ? BLUE : "var(--color-track)" }} />
        ))}
      </div>
      <div className="relative flex h-[300px] items-center justify-center overflow-hidden rounded-[14px] bg-page">
        <span className="absolute left-3 top-3 rounded-full bg-primary-soft px-3 py-1 text-[12px] font-bold text-primary">STEP {String(step + 1).padStart(2, "0")}</span>
        <Figure cls={s.cls} label={s.label} />
      </div>
      <div className="flex flex-col gap-1.5" aria-live="polite">
        <h3 className="text-[18px] font-bold leading-snug text-heading">{s.title}</h3>
        <p className="text-[14px] leading-relaxed text-body">{s.desc}</p>
      </div>
      <div className="flex gap-2">
        {step > 0 ? (
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            className="h-10 flex-1 rounded-[10px] border border-card-border px-4 text-[13px] font-medium text-body hover:text-heading"
          >
            이전
          </button>
        ) : null}
        {last ? (
          <PrimaryButton className="flex-[2]" onClick={onStart} disabled={startDisabled}>
            {startLabel}
          </PrimaryButton>
        ) : (
          <PrimaryButton className="flex-[2]" onClick={() => setStep(step + 1)}>
            다음
          </PrimaryButton>
        )}
      </div>
      <p className="text-[13px] text-muted">
        측정은 30초 동안 그대로 앉아 있고, 일어났다가 다시 앉기를 3번 합니다(총 약 2분). 도중에 일어나거나 많이 움직이면 그 회차만 다시 잽니다.
      </p>
    </Section>
  );
}

function Arrow({ cls, d }: { cls: string; d: string }) {
  return <path className={`ar ${cls}`} d={d} fill="none" stroke={BLUE} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />;
}

/**
 * 의자와 앉은 사람의 옆모습(왼쪽이 등받이). 움직임은 globals.css의 .guide-fig 클래스가 맡는다.
 * 등받이는 등에서 조금 떨어뜨려 그린다. 기대지 않는 자세가 기준이기 때문이다.
 */
function Figure({ cls, label }: { cls: string; label: string }) {
  return (
    <svg viewBox="0 0 320 320" width="280" height="280" className={`guide-fig ${cls}`} role="img" aria-label={label}>
      <line x1="20" y1="290" x2="300" y2="290" stroke={CHAIR_DARK} strokeWidth="2" strokeLinecap="round" />
      <rect x="66" y="62" width="14" height="134" rx="7" fill={CHAIR} />
      <rect x="70" y="200" width="154" height="14" rx="7" fill={CHAIR} />
      <rect x="150" y="214" width="10" height="52" fill={CHAIR_DARK} />
      <line x1="118" y1="270" x2="182" y2="270" stroke={CHAIR_DARK} strokeWidth="8" strokeLinecap="round" />
      <circle cx="120" cy="281" r="6" fill={CHAIR_DARK} />
      <circle cx="180" cy="281" r="6" fill={CHAIR_DARK} />
      <g className="g-person">
        <g className="g-shin">
          <line x1="196" y1="190" x2="196" y2="274" stroke={PERSON} strokeWidth="18" strokeLinecap="round" />
          <line x1="194" y1="282" x2="224" y2="282" stroke={PERSON} strokeWidth="10" strokeLinecap="round" />
        </g>
        <line x1="108" y1="190" x2="196" y2="190" stroke={PERSON} strokeWidth="22" strokeLinecap="round" />
        <g className="g-upper">
          <line x1="108" y1="190" x2="106" y2="106" stroke={PERSON} strokeWidth="26" strokeLinecap="round" />
          <g className="g-head">
            <line x1="107" y1="100" x2="110" y2="84" stroke={PERSON} strokeWidth="12" strokeLinecap="round" />
            <circle cx="112" cy="68" r="19" fill={PERSON} />
          </g>
          <polyline points="108,108 118,150 166,148" fill="none" stroke={ARM} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
      <g className="knee">
        <polyline points="182,190 182,204 196,204" fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinejoin="round" />
        <text x="212" y="236" fontSize="14" fontWeight="700" fill={BLUE}>
          90°
        </text>
      </g>
      <g className="align">
        <line className="align-line" x1="112" y1="40" x2="108" y2="206" stroke={BLUE} strokeWidth="2" strokeDasharray="5 5" />
        {[
          [113, 70],
          [107, 106],
          [108, 190],
        ].map(([cx, cy]) => (
          <circle key={cy} cx={cx} cy={cy} r="4.5" fill="var(--color-page)" stroke={BLUE} strokeWidth="2.5" />
        ))}
      </g>
      <Arrow cls="ar1" d="M214 164 L158 164 M168 155 L158 164 L168 173" />
      <Arrow cls="ar2" d="M146 152 L146 104 M137 114 L146 104 L155 114" />
      <Arrow cls="ar3" d="M244 226 L244 266 M235 257 L244 266 L253 257" />
      <Arrow cls="ar4" d="M150 98 Q168 80 154 58 M147 64 L154 58 L162 63" />
    </svg>
  );
}
