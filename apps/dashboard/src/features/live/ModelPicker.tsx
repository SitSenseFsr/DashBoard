"use client";

import { Check, ChevronDown, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useApi, useQuery, type ModelRecord } from "@/api/rest";
import { ELEMENT_NAMES, elementSymbol } from "./elements";

/**
 * 화면에 보일 모델 이름. 학습 모델은 서버 모델 폴더 이름(id)이고, 폴더 이름이 원소 기호(예: W)면 원소 이름(텅스텐)으로 보인다.
 * 규칙은 "Rule-base"이다. 같은 알고리즘(Random Forest)을 데이터 양만 바꿔 여러 개 학습하므로 알고리즘 이름이 아니라 폴더 이름으로 구분한다.
 */
export function modelLabel(m: { id: string; name: string } | null | undefined): string | null {
  if (!m) return null;
  if (m.id === "rules" || m.name === "rules") return "Rule-base";
  const symbol = elementSymbol(m.id);
  return symbol ? ELEMENT_NAMES[symbol]! : m.id;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** 메뉴 둘째 줄: 몇 명으로 학습했고, 학습에 안 쓴 사람으로 시험해 몇 %를 맞혔는가 */
function modelDetail(m: ModelRecord): string {
  if (m.kind === "rules") return "학습 없이 정해 둔 기준으로 판단";
  const parts: string[] = [];
  if (m.trainedSubjects) parts.push(`${m.trainedSubjects}명으로 학습`);
  if (m.evaluation) parts.push(`${m.evaluation.testSubjects}명 시험 ${pct(m.evaluation.accuracy)}`);
  return parts.join(" · ") || "학습 모델";
}

/** 학습 모델은 많은 사람으로 학습한 것부터, 규칙은 맨 아래 */
function ordered(list: readonly ModelRecord[]): ModelRecord[] {
  return [...list].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "rules" ? 1 : -1;
    return (b.trainedSubjects ?? 0) - (a.trainedSubjects ?? 0) || a.id.localeCompare(b.id);
  });
}

/** 학습 모델이 모두 같은 수의 사람으로 시험했으면 그 수, 아니면 null. 서버는 시험한 사람 수만 알려 준다 */
function sharedTestSize(list: readonly ModelRecord[]): number | null {
  const sizes = list.filter((m) => m.kind !== "rules").map((m) => m.evaluation?.testSubjects ?? null);
  if (sizes.length < 2 || sizes.some((n) => !n) || new Set(sizes).size !== 1) return null;
  return sizes[0];
}

/**
 * 자세를 판단할 분류기 고르기(채팅 앱의 모델 고르기처럼). 서버가 학습 모델을 읽었을 때(`--models-dir`)만 보인다.
 * 칸마다 모델 이름, 몇 명으로 학습했는지, 학습에 안 쓴 사람으로 시험한 정확도를 보이고, 시험 조건이 같으면 가장 정확한 모델에 표시를 단다.
 * 고르면 서버가 다음 1초부터 그 분류기로 판단하고, 판단 5개가 모일 때까지 자세 표시가 잠깐 비었다가 돌아온다.
 */
export function ModelPicker() {
  const { api } = useApi();
  const { hello } = useLiveSeconds();
  const models = useQuery((a) => a.listModels());
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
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
  }, [open]);

  const list = ordered(models.data ?? []);
  if (!api || list.length < 2) return null;
  const activeId = hello?.model?.id ?? list.find((m) => m.active)?.id;
  const active = list.find((m) => m.id === activeId) ?? null;
  const testSize = sharedTestSize(list);
  // 시험한 사람 수가 같을 때만 "가장 정확"을 단다(시험 조건이 다르면 정확도를 견주기 어렵다)
  const best = testSize
    ? list.reduce<ModelRecord | null>((b, m) => (m.evaluation && (!b || m.evaluation.accuracy > b.evaluation!.accuracy) ? m : b), null)
    : null;

  const pick = async (id: string) => {
    if (id === activeId) return setOpen(false);
    setError(null);
    setBusy(id);
    try {
      await api.setActiveModel(id);
      models.reload();
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`판단 모델: ${modelLabel(active) ?? "확인 중"}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-[30px] items-center gap-1 rounded-full px-2.5 text-[13px] font-semibold text-heading hover:bg-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading aria-expanded:bg-chip"
      >
        {modelLabel(active) ?? "모델 확인 중"}
        <ChevronDown size={14} aria-hidden className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="자세를 판단할 모델"
          className="absolute right-0 z-20 mt-2 w-[min(300px,calc(100vw-32px))] rounded-[16px] border border-card-border bg-surface p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.28)]"
        >
          {list.map((m) => {
            const on = m.id === activeId;
            return (
              <button
                key={m.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                disabled={busy !== null}
                onClick={() => pick(m.id)}
                className="flex w-full items-center gap-3 rounded-[11px] px-3 py-2.5 text-left hover:bg-chip focus-visible:bg-chip focus-visible:outline-none disabled:cursor-wait"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[14px] font-semibold text-heading">{modelLabel(m)}</span>
                    {elementSymbol(m.id) ? <span className="font-mono text-[11px] text-muted">{m.id}</span> : null}
                    {best?.id === m.id ? (
                      <span className="flex items-center gap-0.5 rounded-full bg-chip px-1.5 py-px text-[10px] font-medium text-body">
                        <Sparkles size={10} aria-hidden />
                        가장 정확
                      </span>
                    ) : null}
                  </span>
                  <span className="truncate text-[12px] text-muted">{busy === m.id ? "바꾸는 중…" : modelDetail(m)}</span>
                </span>
                {on ? <Check size={16} className="flex-none text-heading" aria-hidden /> : <span className="w-4 flex-none" />}
              </button>
            );
          })}
          {testSize ? (
            <p className="mx-3 mb-1 mt-1 border-t border-card-border pt-2 text-[11px] leading-4 text-muted">
              시험 정확도는 학습에 쓰지 않은 {testSize}명의 자세를 맞힌 비율이에요.
            </p>
          ) : null}
          {error ? <p className="px-3 pb-1.5 pt-1 text-[12px] text-danger">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
