"use client";

import { useSyncExternalStore } from "react";

/**
 * 정해진 값 가운데 하나를 브라우저에 저장하는 설정(화질, 패널 접힘 등)의 훅을 만든다.
 * 같은 화면의 다른 컴포넌트와 다른 탭이 값을 바꿔도 따라간다. 서버 렌더링에서는 fallback을 쓴다.
 */
export function createStoredChoice<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const event = `sitsense:stored:${key}`;
  /** 저장소를 못 쓰는 브라우저(개인 정보 보호 모드 등)에서는 이 값만 쓴다 */
  let mem = fallback;

  const subscribe = (fn: () => void) => {
    window.addEventListener(event, fn);
    window.addEventListener("storage", fn);
    return () => {
      window.removeEventListener(event, fn);
      window.removeEventListener("storage", fn);
    };
  };
  const read = (): T => {
    try {
      const v = window.localStorage.getItem(key);
      return allowed.includes(v as T) ? (v as T) : mem;
    } catch {
      return mem;
    }
  };
  const write = (v: T) => {
    mem = v;
    try {
      window.localStorage.setItem(key, v);
    } catch {}
    window.dispatchEvent(new Event(event));
  };
  const server = () => fallback;

  return function useStoredChoice(): [T, (v: T) => void] {
    return [useSyncExternalStore(subscribe, read, server), write];
  };
}
