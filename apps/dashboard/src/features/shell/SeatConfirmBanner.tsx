"use client";

import { useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useApi } from "@/api/rest";

/** 문구는 나중에 바뀔 수 있으니 여기 한 곳에 모은다 */
export const CONFIRM_TITLE = (name: string) => `잠깐! ${name}님이 맞나요?`;
export const CONFIRM_HINT = "맞다고 확인하기 전에는 자세 판단도 기록도 하지 않습니다.";

/**
 * 오래 비운 뒤(또는 서버를 켠 뒤 처음) 앉으면 서버가 `hello.confirm.pending`을 켠다.
 * 어느 화면에 있어도 보이도록 위쪽에 고정하고, 응답이 있을 때까지 계속 보여 준다.
 * "맞아요"는 서버에 확인을 보내고, "다른 사람이에요"는 프로필 메뉴를 연다(프로필을 고르면 그것도 확인이다).
 */
export function SeatConfirmBanner({ onOther }: { onOther: () => void }) {
  const { api } = useApi();
  const { hello } = useLiveSeconds();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!api || !hello?.confirm?.pending || !hello.user) return null;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.confirmActiveUser();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      role="alertdialog"
      aria-labelledby="seat-confirm-title"
      className="sticky top-3 z-30 mb-5 flex flex-wrap items-center justify-between gap-4 rounded-[18px] border-2 border-warning bg-surface px-6 py-5 shadow-xl"
    >
      <div className="min-w-0">
        <p id="seat-confirm-title" className="text-[22px] font-bold text-heading">
          {CONFIRM_TITLE(hello.user.name)}
        </p>
        <p className="mt-1 text-[13px] text-body">{CONFIRM_HINT}</p>
        {error ? <p className="mt-1 text-[13px] text-danger">{error}</p> : null}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={confirm}
          className="h-11 rounded-[10px] bg-primary px-5 text-[15px] font-semibold text-white disabled:opacity-60"
        >
          맞아요
        </button>
        <button
          type="button"
          onClick={onOther}
          className="h-11 rounded-[10px] border border-card-border px-5 text-[15px] font-medium text-heading hover:bg-chip"
        >
          다른 사람이에요
        </button>
      </div>
    </section>
  );
}
