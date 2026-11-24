"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useSettings } from "@/lib/settings";
import { apiBase, createApi, type Api } from "./client";

/**
 * REST API 사용 가능 여부와 클라이언트. 데이터 출처가 브라우저 mock이면 서버가 없으므로 api는 null이다.
 * `hello`가 다시 오면(사용자·설정·Baseline·모델 변경) `revision`이 바뀐다. 조회 훅은 이 값으로 다시 불러온다.
 */
export function useApi(): { api: Api | null; revision: string; switchToServer: () => void } {
  const [settings, update] = useSettings();
  const { hello, connection } = useLiveSeconds();
  const api = useMemo(
    () => (settings.dataSource === "ws" ? createApi(apiBase(settings.wsUrl)) : null),
    [settings.dataSource, settings.wsUrl],
  );
  const revision = `${connection}|${hello?.user?.id ?? ""}|${hello?.baseline?.id ?? ""}|${hello?.alert.thresholdMs ?? ""}|${hello?.alert.method ?? ""}|${hello?.user?.name ?? ""}|${hello?.model?.id ?? ""}`;
  const switchToServer = useCallback(() => update("dataSource", "ws"), [update]);
  return { api, revision, switchToServer };
}

/** api가 있을 때 load를 부르고, deps나 revision이 바뀌면 다시 부른다 */
export function useQuery<T>(load: ((api: Api) => Promise<T>) | null, deps: readonly unknown[] = []) {
  const { api, revision } = useApi();
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!api || !load) return;
    let alive = true;
    load(api).then(
      (data) => alive && setState({ data, error: null }),
      (e: Error) => alive && setState({ data: null, error: e.message }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, revision, tick, ...deps]);
  return { ...state, reload };
}
