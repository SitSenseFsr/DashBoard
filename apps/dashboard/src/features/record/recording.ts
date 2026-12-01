/**
 * 자세 녹화(posture-eval `seat13-record`와 같은 방법): 자세마다 정해진 시간 동안 /ws/live의 frame·second를
 * `_label`을 붙여 모은다. 결과는 seat13 학습용 JSONL과 보기용 CSV로 저장한다.
 */

export const POSTURES = [
  { label: "P0_upright", name: "바른 자세", instruction: "등을 펴고 엉덩이를 깊숙이 넣어 바르게 앉으세요." },
  { label: "P1_forward", name: "앞으로 숙이기", instruction: "상체를 앞으로 숙이세요." },
  { label: "P2_back", name: "뒤로 기대기", instruction: "등받이에 상체를 뒤로 기대세요." },
  { label: "P3_left", name: "왼쪽 기울이기", instruction: "상체를 왼쪽으로 기울이세요." },
  { label: "P4_right", name: "오른쪽 기울이기", instruction: "상체를 오른쪽으로 기울이세요." },
  { label: "cross_R", name: "오른다리 꼬기", instruction: "오른다리를 왼다리 위에 올려 꼬세요." },
  { label: "cross_L", name: "왼다리 꼬기", instruction: "왼다리를 오른다리 위에 올려 꼬세요." },
] as const;

export type PostureLabel = (typeof POSTURES)[number]["label"];

const FRAME_HZ = 20;
/** 기대 프레임 수의 이 비율보다 적으면 다시 재 보라고 알린다 */
const MIN_FRAME_SHARE = 0.8;

type Message = Record<string, unknown> & { type: string; _label: string };

export interface Take {
  messages: Message[];
  frames: number;
  seconds: number;
  seatedSeconds: number;
}

export type Phase = { phase: "connecting" } | { phase: "prep"; left: number } | { phase: "measure"; left: number };

/** 녹화가 쓸 만한지: 프레임이 모자라거나 앉음이 아닌 초가 있으면 알린다 */
export function takeProblems(take: Take, seconds: number): string[] {
  const out: string[] = [];
  const expected = Math.round(seconds * FRAME_HZ);
  if (take.frames < expected * MIN_FRAME_SHARE) out.push(`프레임이 ${take.frames}개뿐입니다(기대 ${expected}개).`);
  if (take.seconds > 0 && take.seatedSeconds < take.seconds) {
    out.push(`${take.seconds}초 중 ${take.seconds - take.seatedSeconds}초는 앉음으로 판정되지 않았습니다.`);
  }
  return out;
}

/**
 * 서버에 따로 붙어 prep초 동안 자세를 잡게 한 뒤 seconds초 동안 녹화한다. signal로 중간에 멈출 수 있다.
 */
export function recordTake(opts: {
  url: string;
  label: PostureLabel;
  prep: number;
  seconds: number;
  onPhase: (p: Phase) => void;
  signal: AbortSignal;
}): Promise<Take> {
  const { url, label, prep, seconds, onPhase, signal } = opts;
  return new Promise((resolve, reject) => {
    const take: Take = { messages: [], frames: 0, seconds: 0, seatedSeconds: 0 };
    const timers: ReturnType<typeof setTimeout>[] = [];
    let collecting = false;
    let done = false;
    const ws = new WebSocket(url);

    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      collecting = false;
      timers.forEach(clearTimeout);
      signal.removeEventListener("abort", abort);
      ws.onclose = null;
      ws.close();
      if (error) reject(error);
      else resolve(take);
    };
    const abort = () => finish(new DOMException("측정을 멈췄습니다.", "AbortError"));
    signal.addEventListener("abort", abort);

    onPhase({ phase: "connecting" });
    ws.onerror = () => finish(new Error(`서버(${url})에 연결하지 못했습니다.`));
    ws.onclose = () => finish(new Error("측정 중에 서버 연결이 끊겼습니다."));
    ws.onmessage = (event) => {
      if (!collecting || typeof event.data !== "string") return;
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(event.data);
      } catch {
        return;
      }
      if (m.type !== "frame" && m.type !== "second") return;
      take.messages.push({ ...m, type: m.type, _label: label });
      if (m.type === "frame") take.frames += 1;
      else {
        take.seconds += 1;
        if (m.seated) take.seatedSeconds += 1;
      }
    };
    ws.onopen = () => {
      for (let i = 0; i < prep; i++) timers.push(setTimeout(() => onPhase({ phase: "prep", left: prep - i }), i * 1000));
      timers.push(
        setTimeout(() => {
          collecting = true;
          const end = performance.now() + seconds * 1000;
          const tick = () => {
            const left = Math.max(0, end - performance.now());
            onPhase({ phase: "measure", left: Math.ceil(left / 1000) });
            if (left <= 0) finish();
            else timers.push(setTimeout(tick, Math.min(250, left)));
          };
          tick();
        }, prep * 1000),
      );
    };
  });
}

/** seat13 학습용: 메시지 한 줄씩(자세 순서대로) */
export function toJsonl(takes: Partial<Record<PostureLabel, Take>>): string {
  return POSTURES.flatMap((p) => takes[p.label]?.messages ?? [])
    .map((m) => JSON.stringify(m))
    .join("\n")
    .concat("\n");
}

/** 보기용: frame마다 한 줄. label, t_ms, seq, C0.. */
export function toCsv(takes: Partial<Record<PostureLabel, Take>>): string {
  const frames = POSTURES.flatMap((p) => takes[p.label]?.messages ?? []).filter((m) => m.type === "frame");
  const channels = Math.max(0, ...frames.map((m) => (Array.isArray(m.raw) ? m.raw.length : 0)));
  const header = ["label", "t_ms", "seq", ...Array.from({ length: channels }, (_, c) => `C${c}`)].join(",");
  const rows = frames.map((m) => [m._label, m.t ?? "", m.seq ?? "", ...((m.raw as number[]) ?? [])].join(","));
  return [header, ...rows].join("\n").concat("\n");
}

export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
