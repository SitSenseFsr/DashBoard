"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { useApi, useQuery, type ModelRecord } from "@/api/rest";
import { ALGORITHM_NAMES, parseModelId } from "./elements";

type ModelLike = { id: string; name: string; kind?: string; needsBaseline?: boolean; usesBaseline?: boolean };
type Scored = Pick<ModelRecord, "evaluation" | "evaluationWithoutBaseline" | "usesBaseline" | "needsBaseline">;

/**
 * 화면에 보일 모델 이름. 학습 모델 폴더 `Nd-v3`는 "네오디뮴 3.0"(원소 하나가 알고리즘 하나, 버전은 다시 학습한 차례),
 * 규칙은 "Rule-base"다.
 */
export function modelLabel(m: ModelLike | null | undefined): string | null {
  if (!m) return null;
  if (m.id === "rules" || m.name === "rules") return "Rule-base";
  const n = parseModelId(m.id);
  return n.version === null ? n.label : `${n.label} ${n.version}`;
}

/** 기준 자세(Baseline) 없이 앉자마자 판단하는가. 옛 서버는 이 값을 안 보내므로 필요하다고 본다 */
export const baselineFree = (m: ModelLike | null | undefined): boolean => m?.needsBaseline === false;

/** 기준 자세에 견준 값을 쓰는가(재면 그 사람에게 맞춰진다). 옛 서버는 needsBaseline으로 어림한다 */
export const usesBaseline = (m: ModelLike | null | undefined): boolean => m?.usesBaseline ?? m?.needsBaseline !== false;

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** 지금 앉은 사람에게 맞는 시험 정확도: 기준 자세를 쟀으면 그대로, 아니면 기준 자세 없이 판단한 성적 */
function shownAccuracy(m: Scored, calibrated: boolean): number | null {
  const ev = calibrated ? m.evaluation : (m.evaluationWithoutBaseline ?? (m.needsBaseline === false ? null : m.evaluation));
  return ev?.accuracy ?? null;
}

/** 한 버전의 설명: 몇 명으로 학습, 기준 자세 없이·재고 나서의 시험 정확도 */
function versionDetail(m: ModelRecord): string {
  const parts: string[] = [];
  if (m.trainedSubjects) parts.push(`${m.trainedSubjects}명으로 학습`);
  const ev = m.evaluation;
  const without = m.evaluationWithoutBaseline;
  if (!usesBaseline(m)) {
    if (ev) parts.push(`${ev.testSubjects}명 시험 ${pct(ev.accuracy)}`);
    parts.push("기준 자세와 상관없이 판단");
  } else if (ev && without) {
    parts.push(`${ev.testSubjects}명 시험: 기준 자세 없이 ${pct(without.accuracy)}, 재면 ${pct(ev.accuracy)}`);
  } else {
    if (ev) parts.push(`${ev.testSubjects}명 시험 ${pct(ev.accuracy)}`);
    parts.push(baselineFree(m) ? "기준 자세 없이도 판단" : "기준 자세 필요");
  }
  return parts.join(" · ");
}

interface Family {
  key: string;
  label: string;
  algorithm: string | null;
  versions: ModelRecord[];
}

/** 원소(알고리즘)별로 묶는다. 가장 정확한 버전이 높은 줄이 위로, 각 줄 안의 버전은 v1부터 */
function families(list: readonly ModelRecord[], calibrated: boolean): Family[] {
  const by = new Map<string, Family>();
  for (const m of list) {
    if (m.kind === "rules") continue;
    const n = parseModelId(m.id);
    const f = by.get(n.family) ?? { key: n.family, label: n.label, algorithm: ALGORITHM_NAMES[m.name] ?? m.name, versions: [] };
    f.versions.push(m);
    by.set(n.family, f);
  }
  const best = (f: Family) => Math.max(...f.versions.map((m) => shownAccuracy(m, calibrated) ?? 0));
  for (const f of by.values()) {
    f.versions.sort((a, b) => parseModelId(a.id).rank - parseModelId(b.id).rank || a.id.localeCompare(b.id));
  }
  return [...by.values()].sort((a, b) => best(b) - best(a) || a.label.localeCompare(b.label));
}

/** 학습 모델이 모두 같은 수의 사람으로 시험했으면 그 수, 아니면 null. 서버는 시험한 사람 수만 알려 준다 */
function sharedTestSize(list: readonly ModelRecord[]): number | null {
  const sizes = list.filter((m) => m.kind !== "rules").map((m) => m.evaluation?.testSubjects ?? null);
  if (sizes.length < 2 || sizes.some((n) => !n) || new Set(sizes).size !== 1) return null;
  return sizes[0];
}

/**
 * 자세를 판단할 분류기 고르기(채팅 앱의 모델 고르기처럼). 서버가 학습 모델을 읽었을 때(`--models-dir`)만 보인다.
 * 줄 하나가 알고리즘 하나(원소 이름)이고, 그 안의 칩이 버전이다. 칩(버전 3.0 등)에는 지금 앉은 사람에게 맞는 시험 정확도를
 * 단다: 기준 자세를 쟀으면 그 성적, 아니면 기준 자세 없이 판단한 성적. 고른 버전의 자세한 설명은 그 줄 아래에 보인다.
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

  const list = models.data ?? [];
  if (!api || list.length < 2) return null;
  const activeId = hello?.model?.id ?? list.find((m) => m.active)?.id;
  const active = list.find((m) => m.id === activeId) ?? null;
  // 기준 자세를 잰 사람이 앉아 있는가. 그에 따라 칩의 %가 달라진다
  const calibrated = Boolean(hello?.baseline);
  const groups = families(list, calibrated);
  const rules = list.find((m) => m.kind === "rules") ?? null;
  const testSize = sharedTestSize(list);
  const bestId = testSize
    ? list
        .filter((m) => m.kind !== "rules")
        .reduce<{ id: string; acc: number } | null>((b, m) => {
          const acc = shownAccuracy(m, calibrated);
          return acc !== null && (!b || acc > b.acc) ? { id: m.id, acc } : b;
        }, null)?.id
    : undefined;
  const anyFree = list.some((m) => m.kind !== "rules" && baselineFree(m) && usesBaseline(m));

  const pick = async (id: string) => {
    if (id === activeId) return;
    setError(null);
    setBusy(id);
    try {
      await api.setActiveModel(id);
      models.reload();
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
          className="absolute right-0 z-20 mt-2 max-h-[min(560px,70vh)] w-[min(330px,calc(100vw-32px))] overflow-y-auto rounded-[16px] border border-card-border bg-surface p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.28)]"
        >
          {groups.map((f) => {
            const current = f.versions.find((m) => m.id === activeId) ?? null;
            return (
              <div key={f.key} className={`rounded-[11px] px-3 py-2.5 ${current ? "bg-chip" : ""}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex items-baseline gap-1.5">
                    <span className="text-[14px] font-semibold text-heading">{f.label}</span>
                    {f.key !== f.label ? <span className="font-mono text-[11px] text-muted">{f.key}</span> : null}
                  </span>
                  {f.algorithm ? <span className="text-[11px] text-muted">{f.algorithm}</span> : null}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {f.versions.map((m) => {
                    const on = m.id === activeId;
                    const v = parseModelId(m.id).version;
                    const acc = shownAccuracy(m, calibrated);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={on}
                        aria-label={`${modelLabel(m)}: ${versionDetail(m)}`}
                        title={versionDetail(m)}
                        disabled={busy !== null}
                        onClick={() => pick(m.id)}
                        className={`flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium tabular-nums transition-colors disabled:cursor-wait ${
                          on
                            ? "border-heading bg-heading text-surface"
                            : "border-card-border text-body hover:border-muted hover:text-heading"
                        } ${m.id === bestId && !on ? "border-success/60" : ""}`}
                      >
                        {v ?? "기본"}
                        {acc !== null ? <span className={on ? "opacity-80" : "text-muted"}>{pct(acc)}</span> : null}
                        {busy === m.id ? <span className="opacity-70">…</span> : null}
                      </button>
                    );
                  })}
                </div>
                {current ? <p className="mt-1.5 text-[11px] leading-4 text-muted">{versionDetail(current)}</p> : null}
              </div>
            );
          })}
          {rules ? (
            <button
              type="button"
              role="menuitemradio"
              aria-checked={rules.id === activeId}
              disabled={busy !== null}
              onClick={() => pick(rules.id)}
              className={`flex w-full items-center gap-3 rounded-[11px] px-3 py-2.5 text-left hover:bg-chip disabled:cursor-wait ${rules.id === activeId ? "bg-chip" : ""}`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[14px] font-semibold text-heading">Rule-base</span>
                <span className="text-[11px] text-muted">
                  학습 없이 정해 둔 기준으로 판단{baselineFree(rules) ? "" : " · 기준 자세 필요"}
                </span>
              </span>
              {rules.id === activeId ? <Check size={16} className="flex-none text-heading" aria-hidden /> : null}
            </button>
          ) : null}
          <div className="mx-3 mb-1 mt-1 flex flex-col gap-1 border-t border-card-border pt-2 text-[11px] leading-4 text-muted">
            {testSize ? <span>%는 학습에 쓰지 않은 {testSize}명의 자세를 맞힌 비율이에요.</span> : null}
            {anyFree ? (
              calibrated ? (
                <span>기준 자세를 잰 사람 기준이에요. 재지 않은 사람도 바로 판단하지만 조금 덜 정확해요.</span>
              ) : (
                <span>기준 자세를 재지 않아도 모든 모델이 앉자마자 판단해요. 재면 더 정확해지는 모델이 많아요.</span>
              )
            ) : null}
          </div>
          {error ? <p className="px-3 pb-1.5 pt-1 text-[12px] text-danger">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
