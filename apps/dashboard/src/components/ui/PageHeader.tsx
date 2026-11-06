import type { ReactNode } from "react";

/** 페이지 제목 26px/700과 한 줄 설명, 오른쪽 동작 */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[26px] font-bold leading-9 tracking-[-0.01em] text-heading">{title}</h1>
        {subtitle ? <p className="mt-1 text-[14px] leading-6 text-body">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** 설명 문장 안에서 숫자나 상태를 primary 색으로 강조한다 */
export function Highlight({ children }: { children: ReactNode }) {
  return <strong className="num font-semibold text-primary">{children}</strong>;
}
