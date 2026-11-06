"use client";

import { PlugZap } from "lucide-react";
import { useLiveSeconds } from "@/api/live";
import { Button, Card, IconTile } from "@/components/ui";
import { setSetting } from "@/lib/settings";

/** ws 모드에서 서버에 붙지 못했을 때 맨 위에 보이는 안내 */
export function ConnectionNotice() {
  const { source, connection, url } = useLiveSeconds();
  if (source !== "ws" || connection === "open") return null;
  return (
    <Card className="mb-6 flex flex-wrap items-center gap-4 border-warning/40 bg-warning-soft">
      <IconTile icon={PlugZap} tone="warning" />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-bold text-heading">posture-server에 연결 중… ({url})</p>
        <p className="mt-0.5 text-[12px] text-body">
          서버가 켜져 있는지 확인하세요. 연결되면 자동으로 실시간 데이터를 보여 줍니다.
        </p>
      </div>
      <Button variant="secondary" onClick={() => setSetting("dataSource", "mock")}>
        Mock 데이터로 보기
      </Button>
    </Card>
  );
}
