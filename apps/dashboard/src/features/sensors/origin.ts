import type { LiveSecondsSnapshot } from "@/api/live";

export type OriginTone = "success" | "warning" | "danger";

/** 지금 보이는 센서 값이 실제 ESP32 값인지, 샘플이나 재생인지 한 줄로 */
export function sensorOrigin({ source, connection, hello, status, url }: LiveSecondsSnapshot): { tone: OriginTone; text: string; real: boolean } {
  if (source === "mock") return { tone: "warning", text: "브라우저 샘플 데이터 · 실제 센서 값이 아닙니다", real: false };
  if (connection !== "open") return { tone: "danger", text: `posture-server에 연결 중… (${url})`, real: false };
  if (hello?.source === "serial") return { tone: "success", text: `ESP32 연결됨 · ${status?.port ?? "포트 확인 중"}`, real: true };
  if (hello?.source === "replay") return { tone: "warning", text: "측정 파일 재생 중 · 실시간 센서 값이 아닙니다", real: false };
  return { tone: "warning", text: "서버 샘플 착석자(--source mock) · 실제 센서 값이 아닙니다", real: false };
}
