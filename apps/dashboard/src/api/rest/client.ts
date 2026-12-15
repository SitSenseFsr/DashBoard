import type { components } from "@/api/generated/schema";

/**
 * posture-server REST API(`/api`) 클라이언트. 타입은 OpenAPI에서 생성한 `src/api/generated/schema.ts`를 쓴다.
 * 주소는 WebSocket 주소(설정의 wsUrl)에서 만든다: ws://host:8000/ws/live → http://host:8000
 */

type Schemas = components["schemas"];
export type User = Schemas["UserOut"];
export type UserSettings = Schemas["SettingsOut"];
export type Calibration = Schemas["CalibrationOut"];
export type Baseline = Schemas["BaselineOut"];
export type AlertRecord = Schemas["AlertOut"];
export type ModelRecord = Schemas["ModelOut"];
export type AlertMethod = User["alertMethod"];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function apiBase(wsUrl: string): string {
  try {
    // "/ws/live"처럼 경로만 주면 지금 페이지 주소 기준으로 푼다(한 주소로 같이 내보내는 배포).
    const u = new URL(wsUrl, typeof window === "undefined" ? undefined : window.location.href);
    if (u.protocol === "wss:") u.protocol = "https:";
    else if (u.protocol === "ws:") u.protocol = "http:";
    return u.origin;
  } catch {
    return "http://127.0.0.1:8000";
  }
}

async function request<T>(base: string, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", "서버에 연결할 수 없습니다");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.code ?? "http_error", data?.message ?? `요청 실패 (${res.status})`);
  }
  return data as T;
}

/** 서버 주소 하나에 묶인 API 함수 모음 */
export function createApi(base: string) {
  return {
    listUsers: () => request<User[]>(base, "GET", "/api/users"),
    createUser: (name: string) => request<User>(base, "POST", "/api/users", { name }),
    renameUser: (id: number, name: string) => request<User>(base, "PATCH", `/api/users/${id}`, { name }),
    deleteUser: (id: number) => request<void>(base, "DELETE", `/api/users/${id}`),
    getActiveUser: () => request<User>(base, "GET", "/api/active-user"),
    confirmActiveUser: () => request<User>(base, "POST", "/api/active-user/confirm"),
    setActiveUser: (userId: number) => request<User>(base, "PUT", "/api/active-user", { userId }),
    updateSettings: (id: number, patch: Partial<UserSettings>) =>
      request<UserSettings>(base, "PATCH", `/api/users/${id}/settings`, patch),
    startCalibration: () => request<Calibration>(base, "POST", "/api/calibrations"),
    currentCalibration: () => request<Calibration>(base, "GET", "/api/calibrations/current"),
    cancelCalibration: (id: number) => request<Calibration>(base, "DELETE", `/api/calibrations/${id}`),
    listBaselines: (userId: number) => request<Baseline[]>(base, "GET", `/api/users/${userId}/baselines`),
    activeBaseline: (userId: number) => request<Baseline>(base, "GET", `/api/users/${userId}/baselines/active`),
    activateBaseline: (id: number) => request<Baseline>(base, "POST", `/api/baselines/${id}/activate`),
    listAlerts: (q: { userId?: number; limit?: number } = {}) => {
      const p = new URLSearchParams();
      if (q.userId !== undefined) p.set("userId", String(q.userId));
      if (q.limit !== undefined) p.set("limit", String(q.limit));
      return request<AlertRecord[]>(base, "GET", `/api/alerts${p.size ? `?${p}` : ""}`);
    },
    listModels: () => request<ModelRecord[]>(base, "GET", "/api/models"),
    setActiveModel: (modelId: string) => request<ModelRecord>(base, "PUT", "/api/active-model", { modelId }),
    mockStand: (seconds = 6) => request<void>(base, "POST", "/api/mock/stand", { seconds }),
    mockLean: (x: number, y: number, seconds = 45) => request<void>(base, "POST", "/api/mock/lean", { x, y, seconds }),
  };
}

export type Api = ReturnType<typeof createApi>;
