import { Card } from "./Card";

/** 아직 만들지 않은 화면 자리 */
export function ComingSoonCard({ title = "준비 중", description }: { title?: string; description?: string }) {
  return (
    <Card className="flex min-h-[240px] flex-col items-center justify-center text-center">
      <p className="text-[16px] font-bold text-heading">{title}</p>
      {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
    </Card>
  );
}
