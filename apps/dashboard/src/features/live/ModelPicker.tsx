"use client";

import { Check, ChevronDown, Cpu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useApi, useQuery } from "@/api/rest";

/** 모델 이름(서버의 meta.json `model`)을 화면에 보일 이름으로 바꾼다. 메뉴에는 이름만 보인다 */
const MODEL_LABELS: Record<string, string> = {
  rules: "기본 규칙",
  random_forest: "Random Forest",
  decision_tree: "Decision Tree",
  svm: "SVM",
  knn: "KNN",
  logistic_regression: "Logistic Regression",
};

export function modelLabel(m: { id: string; name: string } | null | undefined): string | null {
  return m ? (MODEL_LABELS[m.name] ?? m.id) : null;
}

/**
 * 자세를 판단할 분류기 고르기. 서버가 학습 모델을 읽었을 때(`--models-dir`)만 보인다.
 * 고르면 서버가 다음 1초부터 그 분류기로 판단하고, 판단 5개가 모일 때까지 자세 표시가 잠깐 비었다가 돌아온다.
 */
export function ModelPicker() {
  const { api } = useApi();
  const { hello } = useLiveSeconds();
  const models = useQuery((a) => a.listModels());
  const [open, setOpen] = useState(false);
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

  const list = models.data ?? [];
  if (!api || list.length < 2) return null;
  const activeId = hello?.model?.id ?? list.find((m) => m.active)?.id;
  const active = list.find((m) => m.id === activeId) ?? null;

  const pick = async (id: string) => {
    setError(null);
    try {
      await api.setActiveModel(id);
      models.reload();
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
        aria-label={`판단 모델: ${modelLabel(active) ?? "확인 중"}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-[30px] items-center gap-1.5 rounded-full border border-card-border bg-chip px-3 text-[12px] font-medium text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-heading"
      >
        <Cpu size={13} aria-hidden />
        {modelLabel(active) ?? "모델 확인 중"}
        <ChevronDown size={13} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 z-20 mt-2 w-[220px] rounded-[14px] border border-card-border bg-surface p-2 shadow-xl">
          <p className="px-2.5 pb-1.5 pt-1 text-[12px] text-muted">자세를 판단할 모델</p>
          {list.map((m) => (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={m.id === activeId}
              onClick={() => pick(m.id)}
              className="flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-2 text-left text-[13px] font-medium text-heading hover:bg-chip"
            >
              {modelLabel(m)}
              {m.id === activeId ? <Check size={15} className="flex-none text-success" aria-hidden /> : <span className="w-[15px] flex-none" />}
            </button>
          ))}
          {error ? <p className="px-2.5 pb-1 pt-1 text-[12px] text-danger">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
