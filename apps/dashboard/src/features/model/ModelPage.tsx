import { Section } from "@/features/shell/Section";
import { formatKoreanDate } from "@/lib/posture";
import { CLASS_IDS, CLASS_INFO, type ClassId, MODEL_INFO, type ModelId, percent, SEAT13_EVAL as E } from "./seat13Eval";

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** 같은 색의 옅은 막대(비교 전 값) */
const faded = (color: string) => `color-mix(in srgb, ${color} 40%, var(--color-track))`;
const PRIMARY = "var(--color-primary)";

function setting(model: ModelId, augment: boolean) {
  const s = E.settings.find((x) => x.model === model && x.augment === augment);
  if (!s) throw new Error(`seat13Eval.json: ${model} ${augment ? "증강" : "증강 없음"} 결과가 없음`);
  return s;
}

const MAIN = setting("random_forest", true);
const SUBJECT_RANGE = `${E.subjects[0]}~${E.subjects[E.subjects.length - 1]}`;

/** 13개 센서 방석 자세 분류 실험 결과. 처음 보는 사람도 읽도록 숫자마다 무엇을 쟀는지 한 문장씩 붙인다 */
export function ModelPage() {
  const date = formatKoreanDate(new Date(`${E.date}T00:00:00`));
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[22px] font-bold text-heading">분류 모델</h1>
        <p className="mt-1 text-[13px] text-body">
          13개 센서 방석의 압력만 보고 앉은 자세 {E.protocol.postures}가지를 맞히는 모델을 시험한 결과예요. {date}에 {E.subjects.length}명을 측정했어요.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Headline />
        <Transfer />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PerPosture />
        <PerPerson />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Confusion />
        <div className="flex flex-col gap-5">
          <Models />
          <Method date={date} />
        </div>
      </div>
    </div>
  );
}

function Hero({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[18px] border border-card-border bg-surface px-5 py-5">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      {children}
    </section>
  );
}

function Big({ children }: { children: React.ReactNode }) {
  return <span className="num text-primary">{children}</span>;
}

function Headline() {
  const lo = Math.min(...MAIN.accuracy);
  const hi = Math.max(...MAIN.accuracy);
  return (
    <Hero label={`정확도 · ${MODEL_INFO.random_forest.name}`}>
      <p className="text-[24px] font-bold leading-8 text-heading">
        처음 보는 사람의 자세를 <Big>{percent(mean(MAIN.accuracy))}%</Big> 맞혀요
      </p>
      <p className="text-[13px] leading-6 text-body">
        {E.subjects.length}명 중 한 명을 빼고 나머지 {E.subjects.length - 1}명으로 학습한 뒤, 뺀 사람으로 시험했어요. 이걸 {E.subjects.length}명 모두 한
        번씩 돌린 평균이에요. 시험 보는 사람의 데이터는 학습에 쓰지 않아요.
      </p>
      <p className="rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-[13px] leading-6 text-body">
        학습 데이터를 매번 다르게 늘려 {MAIN.accuracy.length}번 학습해도{" "}
        <b className="num font-semibold text-heading">
          {percent(lo, 1)}~{percent(hi, 1)}%
        </b>
        로 거의 같아요.
      </p>
    </Hero>
  );
}

function Transfer() {
  const t = E.transfer;
  const n = E.subjects.length;
  return (
    <Hero label={`새 사람 ${t.testedOn.length}명(${t.testedOn[0]}~${t.testedOn[t.testedOn.length - 1]}) 기준`}>
      <p className="text-[24px] font-bold leading-8 text-heading">
        학습한 사람이 늘면 <Big>{percent(t.fewerPeople)}%</Big> → <Big>{percent(t.allPeople)}%</Big>
      </p>
      <p className="text-[13px] leading-6 text-body">
        같은 {t.testedOn.length}명을 두 모델로 시험했어요. 하나는 처음 {t.trainedOn.length}명({t.trainedOn.join(", ")})으로만 학습했고, 하나는 {n}명 실험에서 자기를 뺀{" "}
        {n - 1}명으로 학습했어요. 사람이 많을수록 처음 보는 사람을 더 잘 맞혀요.
      </p>
      <Legend items={[[faded(PRIMARY), `${t.trainedOn.length}명으로 학습`], [PRIMARY, `${n - 1}명으로 학습(${n}명 실험)`]]} />
      <div className="flex flex-col gap-2.5">
        {t.perSubject.map((s) => (
          <PairRow
            key={s.id}
            label={<span className="num font-medium text-heading">{s.id}</span>}
            before={{ value: s.fewerPeople, color: faded(PRIMARY), title: `${s.id}: ${t.trainedOn.length}명으로 학습한 모델이 ${percent(s.fewerPeople)}% 맞힘` }}
            after={{ value: s.allPeople, color: PRIMARY, title: `${s.id}: ${n - 1}명으로 학습한 모델이 ${percent(s.allPeople)}% 맞힘` }}
          />
        ))}
      </div>
    </Hero>
  );
}

function PerPosture() {
  const { noAugment, augment } = E.recall;
  const weakest = [...CLASS_IDS].sort((a, b) => augment[a] - augment[b]).slice(0, 2);
  const better = CLASS_IDS.filter((c) => augment[c] - noAugment[c] >= 0.05);
  const worse = CLASS_IDS.filter((c) => augment[c] - noAugment[c] <= -0.05);
  const names = (ids: readonly ClassId[]) => ids.map((c) => CLASS_INFO[c].name).join(", ");
  return (
    <Section title="자세별로 얼마나 맞히나" aside={`${E.subjects.length}명 합계`}>
      <p className="text-[13px] leading-6 text-body">
        가장 약한 자세:{" "}
        {weakest.map((c, i) => (
          <span key={c}>
            {i > 0 ? ", " : null}
            <b className="font-semibold text-heading">{CLASS_INFO[c].name}</b> {percent(augment[c])}%
          </span>
        ))}
        . 방석이 눌리는 모양이 바른 자세와 조금밖에 안 달라서 그래요.
      </p>
      <Legend items={[["color-mix(in srgb, var(--color-body) 40%, var(--color-track))", "증강 없이 학습"], ["var(--color-body)", "증강해서 학습"]]} />
      <div className="flex flex-col gap-2.5">
        {CLASS_IDS.map((c) => {
          const { name, color } = CLASS_INFO[c];
          return (
            <PairRow
              key={c}
              label={
                <span className="flex items-center gap-1.5 text-heading">
                  <span className="size-2 flex-none rounded-full" style={{ background: color }} aria-hidden />
                  {name}
                </span>
              }
              before={{ value: noAugment[c], color: faded(color), title: `${name}: 증강 없이 ${percent(noAugment[c])}% 맞힘` }}
              after={{ value: augment[c], color, title: `${name}: 증강해서 ${percent(augment[c])}% 맞힘` }}
            />
          );
        })}
      </div>
      <p className="rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-[13px] leading-6 text-body">
        증강은 학습할 때만, 있는 녹화를 좌우로 뒤집거나 센서 감도·몸무게를 바꿔 가짜 사람을 더 만들어 넣는 것이에요.
        {better.length ? ` 증강하면 나아지는 자세: ${names(better)}.` : ""}
        {worse.length ? ` 나빠지는 자세: ${names(worse)}.` : ""}
      </p>
    </Section>
  );
}

function PerPerson() {
  const rows = E.perSubject;
  const lo = rows.reduce((a, b) => (b.augment < a.augment ? b : a));
  const hi = rows.reduce((a, b) => (b.augment > a.augment ? b : a));
  const avg = MAIN.accuracy[0];
  return (
    <Section title="사람마다 얼마나 맞히나" aside="증강, 한 명씩 빼고 시험">
      <p className="text-[13px] leading-6 text-body">
        같은 모델인데 가장 낮은 <b className="num font-semibold text-heading">{lo.id}</b> {percent(lo.augment)}%, 가장 높은{" "}
        <b className="num font-semibold text-heading">{hi.id}</b> {percent(hi.augment)}%로 사람마다 차이가 커요. 같은 자세라도 방석이 눌리는
        모양이 사람마다 달라서, 학습한 사람들과 다르게 눌리는 사람은 덜 맞혀요.
      </p>
      <div className="flex items-center gap-2 text-[12px] text-muted">
        <span className="h-3 w-px bg-heading" aria-hidden />
        {E.subjects.length}명 평균 {percent(avg)}%
      </div>
      <div className="flex flex-col gap-2.5">
        {rows.map((s) => (
          <div
            key={s.id}
            className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-3 text-[13px]"
            title={`${s.id}: ${percent(s.augment)}% 맞힘 (증강 없이 학습하면 ${percent(s.noAugment)}%)`}
          >
            <span className="num font-medium text-heading">{s.id}</span>
            <div className="relative">
              <Track value={s.augment} color={PRIMARY} />
              <span className="absolute -top-1 -bottom-1 w-px bg-heading" style={{ left: `${avg * 100}%` }} aria-hidden />
            </div>
            <b className="num text-right font-medium text-heading">{percent(s.augment)}%</b>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Confusion() {
  const share = E.confusion.map((row) => {
    const total = row.reduce((a, b) => a + b, 0);
    return row.map((v) => (total ? v / total : 0));
  });
  const mixups = CLASS_IDS.flatMap((truth, i) => CLASS_IDS.map((pred, j) => ({ truth, pred, v: i === j ? 0 : share[i][j] })))
    .sort((a, b) => b.v - a.v)
    .slice(0, 2);
  return (
    <Section title="무엇을 헷갈리나" aside={`${E.subjects.length}명 합계`}>
      <p className="text-[13px] leading-6 text-body">
        가장 많이 헷갈린 것(실제 → 모델 판단):{" "}
        {mixups.map((m, i) => (
          <span key={`${m.truth}${m.pred}`}>
            {i > 0 ? ", " : null}
            <b className="font-semibold text-heading">{CLASS_INFO[m.truth].name}</b> → <b className="font-semibold text-heading">{CLASS_INFO[m.pred].name}</b>{" "}
            {percent(m.v)}%
          </span>
        ))}
        .
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[540px] border-separate border-spacing-[3px] text-[12px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 shadow-[0_0_0_3px_var(--color-surface)] bg-surface px-1 pb-1 text-left align-bottom font-medium text-muted">실제 자세 ↓ · 모델 판단 →</th>
              {CLASS_IDS.map((c) => (
                <th key={c} scope="col" className="px-1 pb-1 font-medium text-body">
                  {CLASS_INFO[c].short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CLASS_IDS.map((truth, i) => {
              const total = E.confusion[i].reduce((a, b) => a + b, 0);
              return (
                <tr key={truth}>
                  <th scope="row" className="sticky left-0 z-10 shadow-[0_0_0_3px_var(--color-surface)] whitespace-nowrap bg-surface px-1 text-left font-medium text-heading">
                    <span className="flex items-center gap-1.5">
                      <span className="size-2 flex-none rounded-full" style={{ background: CLASS_INFO[truth].color }} aria-hidden />
                      {CLASS_INFO[truth].name}
                    </span>
                  </th>
                  {CLASS_IDS.map((pred, j) => {
                    const v = share[i][j];
                    const n = E.confusion[i][j];
                    return (
                      <td
                        key={pred}
                        title={`실제 ${CLASS_INFO[truth].name} ${total}개 중 ${n}개(${percent(v)}%) → 모델 판단 ${CLASS_INFO[pred].name}`}
                        className={`num h-10 min-w-[52px] rounded-[6px] text-center ${i === j ? "font-semibold text-heading ring-1 ring-inset ring-heading/50" : v >= 0.3 ? "text-heading" : "text-body"}`}
                        style={{ background: `color-mix(in srgb, var(--color-primary) ${Math.round(v * 85)}%, var(--color-surface-2))` }}
                      >
                        {n ? `${percent(v)}%` : <span className="text-muted">·</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] leading-5 text-muted">
        한 줄이 실제로 앉은 자세 하나예요({E.subjects.length}명 × {E.protocol.secondsPerPosture}초). 칸의 숫자는 그 자세를 모델이 어느 자세로 봤는지의 비율이고,
        많을수록 진해요. 테두리 친 대각선 칸이 맞힌 비율이에요.
      </p>
    </Section>
  );
}

function Models() {
  const rows = [...E.settings].sort((a, b) => mean(b.accuracy) - mean(a.accuracy));
  return (
    <Section title="모델 비교" aside="한 명씩 빼고 시험한 정확도">
      <div className="flex flex-col gap-3">
        {rows.map((s) => {
          const acc = mean(s.accuracy);
          const main = s === MAIN;
          return (
            <div key={`${s.model}-${s.augment}`} className="flex flex-col gap-1.5" title={`${MODEL_INFO[s.model].name}: ${MODEL_INFO[s.model].how}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[13px]">
                <span className="text-heading">
                  {MODEL_INFO[s.model].name} <span className="text-muted">· {s.augment ? "증강" : "증강 없음"}</span>
                  {main ? <span className="ml-1.5 rounded-full bg-chip px-2 py-0.5 text-[11px] text-body">이 화면의 모델</span> : null}
                </span>
                <span className="num text-[12px] text-muted">
                  {s.accuracy.length > 1 ? `${s.accuracy.length}번 ${percent(Math.min(...s.accuracy), 1)}~${percent(Math.max(...s.accuracy), 1)}% · ` : ""}F1{" "}
                  {percent(mean(s.macroF1), 1)}%
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_48px] items-center gap-3">
                <Track value={acc} color={main ? PRIMARY : "var(--color-body)"} />
                <b className="num text-right text-[13px] font-medium text-heading">{percent(acc, 1)}%</b>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[12px] leading-5 text-muted">
        {Object.values(MODEL_INFO)
          .map((m) => `${m.name}: ${m.how}.`)
          .join(" ")}{" "}
        F1은 자세마다 점수를 따로 매겨 평균 낸 값이라, 약한 자세가 있으면 정확도보다 낮아요.
      </p>
    </Section>
  );
}

function Method({ date }: { date: string }) {
  const p = E.protocol;
  const items: [string, string][] = [
    ["측정", `${date}, ${E.subjects.length}명(${SUBJECT_RANGE}). 자세 ${p.postures}개를 ${p.secondsPerPosture}초씩 앉아 녹화했어요.`],
    ["입력", `${p.windowSeconds}초마다 센서 13개 값, 그리고 그 사람이 바르게 앉았을 때와 비교해 바뀐 양.`],
    ["시험", `한 명을 빼고 나머지로 학습한 뒤 뺀 사람으로 시험. ${E.subjects.length}명 모두 한 번씩.`],
    ["증강", "학습 데이터에만 넣어요. 좌우 대칭, 센서 감도·몸무게(하중) 바꾸기, 센서 하나가 죽은 경우. 시험은 늘 실제 녹화로만 해요."],
  ];
  return (
    <Section title="어떻게 시험했나">
      <dl className="grid grid-cols-[44px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px] leading-6">
        {items.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-body">{v}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Track({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-track">
      <span className="block h-full rounded-full" style={{ width: `${value * 100}%`, background: color }} />
    </div>
  );
}

type BarSpec = { value: number; color: string; title: string };

/** 같은 항목의 전·후 두 막대(옅은 막대가 전) */
function PairRow({ label, before, after }: { label: React.ReactNode; before: BarSpec; after: BarSpec }) {
  return (
    <div className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-x-3 text-[13px]">
      {label}
      <div className="flex flex-col gap-1">
        {[before, after].map((b, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_40px] items-center gap-2" title={b.title}>
            <Track value={b.value} color={b.color} />
            <span className={`num text-right text-[12px] ${i ? "font-medium text-heading" : "text-muted"}`}>{percent(b.value)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
      {items.map(([color, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-full" style={{ background: color }} aria-hidden />
          {label}
        </span>
      ))}
    </div>
  );
}
