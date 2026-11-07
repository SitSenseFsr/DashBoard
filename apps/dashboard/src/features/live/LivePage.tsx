import { ConnectionNotice } from "./ConnectionNotice";
import { LiveHeader } from "./LiveHeader";
import { PressureCard } from "./PressureCard";

/** `/` 실시간 화면(요구사항 명세서 기능 10). 압력 분포만 둔다 */
export function LivePage() {
  return (
    <>
      <LiveHeader />
      <ConnectionNotice />
      <div className="grid grid-cols-1 gap-5">
        <PressureCard />
      </div>
    </>
  );
}
