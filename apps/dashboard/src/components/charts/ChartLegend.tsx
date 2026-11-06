export interface LegendItem {
  key: string;
  label: string;
  color: string;
  /** 선 범례는 짧은 선, 면 범례는 점 */
  shape?: "line" | "dot";
}

/** 차트 위나 아래의 가로 범례. 글자는 본문 색, 색은 옆의 표식만 가진다 */
export function ChartLegend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((it) => (
        <li key={it.key} className="flex items-center gap-1.5 text-[12px] font-medium text-body">
          {it.shape === "line" ? (
            <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: it.color }} aria-hidden />
          ) : (
            <span className="size-2 rounded-full" style={{ backgroundColor: it.color }} aria-hidden />
          )}
          {it.label}
        </li>
      ))}
    </ul>
  );
}
