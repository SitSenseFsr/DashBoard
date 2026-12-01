"use client";

import { useState } from "react";
import { useLiveSeconds } from "@/api/live";
import { isPostureId, LEG_CROSS_LABELS } from "@/api/live/types";
import { POSTURE_WORDS } from "@/lib/postureWords";
import { useApi, useQuery, type AlertMethod, type User } from "@/api/rest";
import { GhostButton, NeedServer, PrimaryButton, Section } from "@/features/shell/Section";

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** `/settings` 프로필(사용자)과 알림 설정, 알림 이력 */
export function SettingsPage() {
  const { api, switchToServer } = useApi();
  const { hello } = useLiveSeconds();
  const users = useQuery((a) => a.listUsers());
  const activeId = hello?.user?.id ?? null;
  const alerts = useQuery(activeId !== null ? (a) => a.listAlerts({ userId: activeId, limit: 20 }) : null, [activeId]);
  const [error, setError] = useState<string | null>(null);

  if (!api) return <NeedServer onConnect={switchToServer} />;
  const active = users.data?.find((u) => u.id === activeId) ?? null;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      users.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[22px] font-bold text-heading">설정</h1>
      {error ? <p className="text-[13px] text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
          <Section title="프로필" aside="비밀번호 없이 지금 앉은 사람만 고릅니다">
            <ul className="flex flex-col gap-1.5">
              {(users.data ?? []).map((u) => (
                <ProfileRow
                  key={u.id}
                  user={u}
                  active={u.id === activeId}
                  onPick={() => run(() => api.setActiveUser(u.id))}
                  onRename={(name) => run(() => api.renameUser(u.id, name))}
                  deleteBlock={u.id === activeId ? "지금 쓰는 프로필은 지울 수 없습니다" : (users.data?.length ?? 0) <= 1 ? "마지막 프로필은 지울 수 없습니다" : null}
                  onDelete={() => run(() => api.deleteUser(u.id))}
                />
              ))}
            </ul>
            <AddProfile onAdd={(name) => run(() => api.createUser(name))} />
            <p className="text-[12px] text-muted">
              실험 참가자는 이름 대신 익명 ID(P01, P02 …)로 만드세요. 사람마다 기준 자세, 알림 설정, 기록이 따로 쌓입니다.
            </p>
          </Section>
        </div>

        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
          {active ? <AlertSettings key={`${active.id}-${active.thresholdSec}-${active.alertMethod}`} user={active} onSave={(patch) => run(() => api.updateSettings(active.id, patch))} /> : null}
          <Section title="최근 알림" aside={active ? active.name : undefined}>
            {alerts.data && alerts.data.length ? (
              <ul className="flex flex-col gap-1.5">
                {alerts.data.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 rounded-[10px] bg-page px-3 py-2 text-[13px]">
                    <span className="text-heading">{isPostureId(a.postureId) ? POSTURE_WORDS[a.postureId].noun : a.postureId === "XR" || a.postureId === "XL" ? LEG_CROSS_LABELS[a.postureId] : a.postureId}</span>
                    <span className="font-mono text-[12px] text-body">
                      {fmtTime(a.alertedAt)}
                      {a.resolvedAt ? ` ~ ${fmtTime(a.resolvedAt).split(" ").pop()}` : " · 아직 이어지는 중"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">아직 알림이 없습니다.</p>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

function ProfileRow({
  user,
  active,
  onPick,
  onRename,
  deleteBlock,
  onDelete,
}: {
  user: User;
  active: boolean;
  onPick: () => void;
  onRename: (name: string) => void;
  /** null이 아니면 삭제할 수 없는 이유 */
  deleteBlock: string | null;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-page px-3 py-2.5">
      {editing ? (
        <form
          className="flex min-w-0 flex-1 gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onRename(name.trim());
            setEditing(false);
          }}
        >
          <input
            autoFocus
            value={name}
            maxLength={30}
            onChange={(e) => setName(e.target.value)}
            aria-label="프로필 이름"
            className="h-8 min-w-0 flex-1 rounded-[8px] border border-card-border bg-surface px-2.5 text-[13px] text-heading"
          />
          <button type="submit" className="text-[12px] text-primary">저장</button>
        </form>
      ) : (
        <div className="min-w-0">
          <div className="truncate text-[14px] font-medium text-heading">{user.name}</div>
          <div className="text-[12px] text-muted">
            {user.hasBaseline ? "기준 자세 있음" : "기준 자세 없음"} · 알림 {user.thresholdSec}초
          </div>
          {deleteBlock ? <div className="text-[12px] text-muted">삭제 불가: {deleteBlock}</div> : null}
        </div>
      )}
      <div className="flex items-center gap-3 text-[12px]">
        {!editing ? (
          <button type="button" onClick={() => setEditing(true)} className="text-body hover:text-heading">
            이름 바꾸기
          </button>
        ) : null}
        <button
          type="button"
          disabled={deleteBlock !== null}
          title={deleteBlock ?? undefined}
          onClick={() => {
            if (window.confirm(`"${user.name}" 프로필을 삭제할까요?\n\n세션, 자세, 알림 기록까지 모두 삭제됩니다. 되돌릴 수 없습니다.`)) onDelete();
          }}
          className="text-danger disabled:cursor-not-allowed disabled:opacity-40"
        >
          삭제
        </button>
        {active ? (
          <span className="rounded-full bg-success-soft px-2.5 py-1 text-success">앉아 있음</span>
        ) : (
          <button type="button" onClick={onPick} className="rounded-full border border-card-border px-2.5 py-1 text-heading hover:bg-chip">
            이 사람으로 바꾸기
          </button>
        )}
      </div>
    </li>
  );
}

function AddProfile({ onAdd }: { onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onAdd(name.trim());
        setName("");
      }}
    >
      <input
        value={name}
        maxLength={30}
        onChange={(e) => setName(e.target.value)}
        placeholder="새 프로필 이름"
        aria-label="새 프로필 이름"
        className="h-10 min-w-0 flex-1 rounded-[10px] border border-card-border bg-page px-3 text-[13px] text-heading placeholder:text-muted"
      />
      <GhostButton type="submit">추가</GhostButton>
    </form>
  );
}

function AlertSettings({ user, onSave }: { user: User; onSave: (patch: { thresholdSec?: number; alertMethod?: AlertMethod }) => void }) {
  const [sec, setSec] = useState(user.thresholdSec);
  const [method, setMethod] = useState<AlertMethod>(user.alertMethod);
  const dirty = sec !== user.thresholdSec || method !== user.alertMethod;
  return (
    <Section title="알림 설정" aside={user.name}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="threshold" className="flex justify-between text-[13px] text-body">
          <span>기준 자세를 벗어난 채 이만큼 지나면 알림</span>
          <b className="font-mono text-heading">{sec}초</b>
        </label>
        <input
          id="threshold"
          type="range"
          min={5}
          max={300}
          step={5}
          value={sec}
          onChange={(e) => setSec(Number(e.target.value))}
          className="w-full accent-[#d9dde2]"
        />
        <div className="flex justify-between text-[11px] text-muted">
          <span>5초</span>
          <span>기본 30초 (요구사항 기능 7)</span>
          <span>300초</span>
        </div>
      </div>
      <div role="radiogroup" aria-label="알림 방식" className="grid grid-cols-2 gap-1.5">
        {(
          [
            ["dashboard", "대시보드", "화면에 알림을 띄웁니다"],
            ["vibration", "진동", "펌웨어 연결 전이라 아직 화면에만 뜹니다"],
          ] as const
        ).map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={method === value}
            onClick={() => setMethod(value)}
            className="rounded-[10px] border border-card-border px-3 py-2.5 text-left aria-checked:border-[#5a6068] aria-checked:bg-chip"
          >
            <div className="text-[13px] font-medium text-heading">{label}</div>
            <div className="text-[11px] text-muted">{hint}</div>
          </button>
        ))}
      </div>
      <PrimaryButton disabled={!dirty} onClick={() => onSave({ thresholdSec: sec, alertMethod: method })}>
        저장
      </PrimaryButton>
    </Section>
  );
}
