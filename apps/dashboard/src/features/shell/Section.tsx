import type { ReactNode } from "react";

/** 어두운 카드 한 칸. 제목 오른쪽에 짧은 보조 문구를 둘 수 있다 */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`flex flex-col gap-3.5 rounded-[18px] border border-card-border bg-surface px-5 py-[18px] ${className ?? ""}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-heading">{title}</h2>
        {aside ? <span className="text-[12px] text-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** 브라우저 mock 데이터일 때: 이 화면은 서버가 있어야 한다는 안내 */
export function NeedServer({ onConnect }: { onConnect: () => void }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-card-border bg-surface px-5 py-5">
      <div>
        <p className="text-[15px] font-semibold text-heading">posture-server에 연결해야 쓸 수 있습니다</p>
        <p className="mt-1 text-[13px] text-body">
          지금은 브라우저 안 샘플 데이터를 보고 있습니다. 프로필, 기준 자세 측정, 알림은 서버가 저장하고 판단합니다.
        </p>
      </div>
      <button type="button" onClick={onConnect} className="h-10 rounded-[10px] bg-primary px-4 text-[13px] font-medium text-white">
        서버에 연결
      </button>
    </section>
  );
}

export function PrimaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`h-10 rounded-[10px] bg-primary px-4 text-[13px] font-medium text-white hover:bg-primary-hover disabled:opacity-50 ${props.className ?? ""}`}
    />
  );
}

export function GhostButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`h-10 rounded-[10px] border border-card-border px-4 text-[13px] font-medium text-body hover:text-heading disabled:opacity-50 ${props.className ?? ""}`}
    />
  );
}
