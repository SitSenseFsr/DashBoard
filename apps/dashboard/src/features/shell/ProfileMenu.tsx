"use client";

import { Check, ChevronDown, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useApi, useQuery } from "@/api/rest";

/**
 * 지금 의자에 앉은 사람 고르기(프로필 방식, 비밀번호 없음). 고르면 서버가 그 사람의 Baseline과 설정으로 판단한다.
 * 브라우저 mock 데이터일 때는 서버가 없으므로 "서버에 연결" 버튼만 보인다.
 */
export function ProfileMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { api, switchToServer } = useApi();
  const { hello } = useLiveSeconds();
  const users = useQuery((a) => a.listUsers());
  const setOpen = onOpenChange;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  if (!api) {
    return (
      <button
        type="button"
        onClick={switchToServer}
        className="flex h-[34px] items-center gap-2 rounded-full border border-card-border bg-surface px-3.5 text-[13px] text-body hover:text-heading"
      >
        <UserRound size={15} aria-hidden />
        서버에 연결해 프로필 쓰기
      </button>
    );
  }

  const current = hello?.user ?? null;
  const pick = async (id: number) => {
    setError(null);
    try {
      await api.setActiveUser(id);
      users.reload();
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const add = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setError(null);
    try {
      const created = await api.createUser(trimmed);
      await api.setActiveUser(created.id);
      setName("");
      setAdding(false);
      users.reload();
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-[34px] items-center gap-2 rounded-full border border-card-border bg-chip px-3.5 text-[13px] font-medium text-heading"
      >
        <UserRound size={15} aria-hidden />
        {current ? current.name : "사용자 확인 중"}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-2 w-[260px] rounded-[14px] border border-card-border bg-surface p-2 shadow-xl"
        >
          <p className="px-2.5 pb-1.5 pt-1 text-[12px] text-muted">지금 의자에 앉은 사람</p>
          {(users.data ?? []).map((u) => (
            <button
              key={u.id}
              type="button"
              role="menuitemradio"
              aria-checked={u.id === current?.id}
              onClick={() => pick(u.id)}
              className="flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-heading hover:bg-chip"
            >
              <span className="min-w-0 truncate">{u.name}</span>
              <span className="flex items-center gap-2 text-[11px] text-muted">
                {u.hasBaseline ? "기준 있음" : "기준 없음"}
                {u.id === current?.id ? <Check size={14} className="text-success" aria-hidden /> : <span className="w-[14px]" />}
              </span>
            </button>
          ))}
          <div className="my-1.5 h-px bg-card-border" />
          {adding ? (
            <form
              className="flex gap-1.5 px-1"
              onSubmit={(e) => {
                e.preventDefault();
                void add();
              }}
            >
              <input
                autoFocus
                value={name}
                maxLength={30}
                onChange={(e) => setName(e.target.value)}
                placeholder="이름 또는 참가자 ID (예: P01)"
                aria-label="새 프로필 이름"
                className="h-9 min-w-0 flex-1 rounded-[8px] border border-card-border bg-page px-2.5 text-[13px] text-heading placeholder:text-muted"
              />
              <button type="submit" className="h-9 rounded-[8px] bg-primary px-3 text-[13px] font-medium text-white">
                추가
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[13px] text-body hover:bg-chip hover:text-heading"
            >
              <Plus size={15} aria-hidden /> 새 프로필
            </button>
          )}
          <Link
            href="/settings"
            onClick={() => setOpen(false)}
            className="block rounded-[9px] px-2.5 py-2 text-[13px] text-body hover:bg-chip hover:text-heading"
          >
            프로필과 알림 설정
          </Link>
          {error ? <p className="px-2.5 pb-1 text-[12px] text-danger">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
