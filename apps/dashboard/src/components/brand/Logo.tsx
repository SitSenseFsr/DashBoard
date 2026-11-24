import { useId } from "react";

/**
 * SitSense 로고. 사이보그 느낌의 금속 판(모서리를 깎은 팔각형)에 회로선으로 된 S를 새기고,
 * 회로의 양 끝을 센서 노드처럼 빛나게 했다. 색은 의자 빛 띠와 같은 청록(#38e0c8)이다.
 * 같은 모양을 파비콘(src/app/icon.svg)에도 쓴다.
 */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const plate = `plate-${id}`;
  const edge = `edge-${id}`;
  const glow = `glow-${id}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={plate} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#323a44" />
          <stop offset="0.55" stopColor="#1a1f25" />
          <stop offset="1" stopColor="#0e1114" />
        </linearGradient>
        <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a96a3" />
          <stop offset="0.5" stopColor="#3b434c" />
          <stop offset="1" stopColor="#5d6873" />
        </linearGradient>
        <filter id={glow} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {/* 금속 판과 안쪽 홈 */}
      <path d="M15 3h34l12 12v34L49 61H15L3 49V15z" fill={`url(#${plate})`} stroke={`url(#${edge})`} strokeWidth="2" />
      <path d="M17.5 8h29l9.5 9.5v29L46.5 56h-29L8 46.5v-29z" fill="none" stroke="#38e0c8" strokeOpacity="0.18" strokeWidth="1" />
      {/* 판을 고정한 리벳 */}
      {[
        [13, 13],
        [51, 13],
        [13, 51],
        [51, 51],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="#5d6873" />
      ))}
      {/* 회로선 S */}
      <g filter={`url(#${glow})`} fill="none" stroke="#38e0c8" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M43 19H27l-6 6v3l4 4h14l4 4v3l-6 6H21" />
      </g>
      {/* 센서 노드(회로의 양 끝)와 가운데 눈 */}
      <circle cx="43" cy="19" r="3.6" fill="#0e1114" stroke="#38e0c8" strokeWidth="2" />
      <circle cx="21" cy="45" r="3.6" fill="#0e1114" stroke="#38e0c8" strokeWidth="2" />
      <circle cx="32" cy="32" r="2" fill="#e8fffb" filter={`url(#${glow})`} />
      {/* 스캔선 */}
      <path d="M9 32h8M47 32h8" stroke="#38e0c8" strokeOpacity="0.45" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

/** 헤더용: 마크 + 글자. SIT은 금속색, SENSE는 청록으로 빛나게 */
export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={30} />
      <span className="font-mono text-[14px] font-bold tracking-[0.16em]">
        <span className="text-[#c7cdd3]">SIT</span>
        <span className="text-[#38e0c8] [text-shadow:0_0_10px_rgba(56,224,200,0.45)]">SENSE</span>
      </span>
    </span>
  );
}
