"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * 브라우저에 저장하는 대시보드 설정. localStorage 키는 바꾸지 않는다(사용자 브라우저에 남아 있다).
 * 기본값은 NEXT_PUBLIC_DATA_SOURCE, NEXT_PUBLIC_WS_URL 환경 변수로 바꿀 수 있다.
 */

export type DataSource = "mock" | "ws";

export interface DashboardSettings {
  dataSource: DataSource;
  wsUrl: string;
}

export const SETTINGS_KEYS: Record<keyof DashboardSettings, string> = {
  dataSource: "sitsense.dataSource",
  wsUrl: "sitsense.wsUrl",
};

const envSource = process.env.NEXT_PUBLIC_DATA_SOURCE;

export const DEFAULT_SETTINGS: DashboardSettings = {
  dataSource: envSource === "ws" ? "ws" : "mock",
  wsUrl: process.env.NEXT_PUBLIC_WS_URL || "ws://127.0.0.1:8000/ws/live",
};

const CHANGE_EVENT = "sitsense:settings";

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

let cache: { raw: string; value: DashboardSettings } | null = null;

/** 현재 설정. 서버에서 부르면 기본값을 돌려준다 */
export function getSettings(): DashboardSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  const source = readKey(SETTINGS_KEYS.dataSource);
  const url = readKey(SETTINGS_KEYS.wsUrl);
  const raw = `${source}\u0000${url}`;
  if (cache?.raw === raw) return cache.value;
  const value: DashboardSettings = {
    dataSource: source === "ws" || source === "mock" ? source : DEFAULT_SETTINGS.dataSource,
    wsUrl: url && url.trim() ? url.trim() : DEFAULT_SETTINGS.wsUrl,
  };
  cache = { raw, value };
  return value;
}

export function setSetting<K extends keyof DashboardSettings>(
  key: K,
  value: DashboardSettings[K],
): void {
  try {
    window.localStorage.setItem(SETTINGS_KEYS[key], String(value));
  } catch {
    // 저장소를 쓸 수 없으면(사파리 개인 정보 보호 모드 등) 바꾸지 않는다.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function resetSettings(): void {
  try {
    for (const key of Object.values(SETTINGS_KEYS)) window.localStorage.removeItem(key);
  } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || Object.values(SETTINGS_KEYS).includes(e.key)) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const getServerSettings = () => DEFAULT_SETTINGS;

/**
 * 설정을 읽고 바꾸는 훅. 다른 탭에서 바꿔도 따라간다.
 * const [settings, update] = useSettings(); update("dataSource", "ws");
 */
export function useSettings(): [
  DashboardSettings,
  <K extends keyof DashboardSettings>(key: K, value: DashboardSettings[K]) => void,
] {
  const settings = useSyncExternalStore(subscribe, getSettings, getServerSettings);
  const update = useCallback(
    <K extends keyof DashboardSettings>(key: K, value: DashboardSettings[K]) => setSetting(key, value),
    [],
  );
  return [settings, update];
}
