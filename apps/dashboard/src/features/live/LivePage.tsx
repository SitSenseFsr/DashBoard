import { ConnectionNotice } from "./ConnectionNotice";
import { LiveHeader } from "./LiveHeader";
import { LiveStatCards } from "./LiveStatCards";
import { PostureFigureCard } from "./PostureFigureCard";
import { PostureTimeCard } from "./PostureTimeCard";
import { PressureCard } from "./PressureCard";
import { RawSensorCard } from "./RawSensorCard";
import { TrendCard } from "./TrendCard";

/** `/` 실시간 화면(요구사항 명세서 기능 10) */
export function LivePage() {
  return (
    <>
      <LiveHeader />
      <ConnectionNotice />
      <LiveStatCards />
      <div className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <PressureCard />
        </div>
        <PostureFigureCard />
      </div>
      <div className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <TrendCard />
        </div>
        <PostureTimeCard />
      </div>
      <RawSensorCard />
    </>
  );
}
