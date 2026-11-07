import { ConnectionNotice } from "./ConnectionNotice";
import { LiveHeader } from "./LiveHeader";
import { PressureCard } from "./PressureCard";
import { TrendCard } from "./TrendCard";

/** `/` 실시간 화면(요구사항 명세서 기능 10). 압력 분포와 주요 지표 추이만 둔다 */
export function LivePage() {
  return (
    <>
      <LiveHeader />
      <ConnectionNotice />
      <div className="grid grid-cols-1 gap-5">
        <PressureCard />
        <TrendCard />
      </div>
    </>
  );
}
