"""Summarize the recordings of one run into report.md (design doc 6.1, test 1).

Works on raw ADC values only. Balance features and posture decisions belong to posture-server
and are not computed here.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
import sys
from collections import defaultdict
from itertools import combinations
from pathlib import Path
from statistics import fmean, median, pstdev

CHANNEL_COUNT = 16
CHANNELS = range(CHANNEL_COUNT)
SATURATED = 4090  # ADC is 12 bit; at or above this the reading has hit the ceiling
MIN_RISE = 50  # a pressed sensor that rises less than this did not respond
ACTIVE = 100  # a sensor this far above its empty-chair value counts as loaded
NAME = re.compile(
    r"(?:(?P<zero>zero)|press-C(?P<channel>\d{2})|posture-(?P<psubject>U\d+)-(?P<label>P\d)|drift-(?P<dsubject>U\d+))"
    r"-(?P<rep>\d+)"
)

Rows = list[tuple[int, list[int]]]  # (t_ms, values)


class Recording:
    def __init__(self, path: Path):
        self.path = path
        self.phases: dict[str, Rows] = defaultdict(list)
        with path.open(newline="", encoding="utf-8") as handle:
            reader = csv.reader(handle)
            next(reader)
            for row in reader:
                self.phases[row[1]].append((int(row[0]), [int(v) for v in row[2:]]))
        meta_path = path.with_suffix(".json")
        self.meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}

    def window(self, phase: str, skip_head_ms: int = 0, skip_tail_ms: int = 0, last_ms: int | None = None) -> Rows:
        """Rows of a phase, without the edges where the person is still moving."""
        rows = self.phases.get(phase, [])
        if not rows:
            return []
        first, last = rows[0][0], rows[-1][0]
        low = first + skip_head_ms if last_ms is None else last - last_ms
        return [row for row in rows if low <= row[0] <= last - skip_tail_ms]

    def all_rows(self) -> Rows:
        return sorted(row for rows in self.phases.values() for row in rows)


def column(rows: Rows, channel: int) -> list[int]:
    return [values[channel] for _, values in rows]


def means(rows: Rows) -> list[float]:
    return [fmean(column(rows, c)) if rows else math.nan for c in CHANNELS]


def stds(rows: Rows) -> list[float]:
    return [pstdev(column(rows, c)) if rows else math.nan for c in CHANNELS]


def distance(a: list[float], b: list[float]) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


def num(value: float, digits: int = 0) -> str:
    if value is None or math.isnan(value):
        return "-"
    text = f"{value:.{digits}f}"
    return text.lstrip("-") if float(text) == 0 else text


def table(header: list[str], rows: list[list[str]]) -> list[str]:
    return ["| " + " | ".join(header) + " |", "|" + "---|" * len(header), *("| " + " | ".join(r) + " |" for r in rows), ""]


def grid(values: list[float]) -> list[str]:
    """16 values, four per line, in channel order (C0..C3 / C4..C7 / ...)."""
    lines = ["```text"]
    for start in range(0, CHANNEL_COUNT, 4):
        lines.append("  ".join(f"C{c:<2} {num(values[c]):>4}" for c in range(start, start + 4)))
    return [*lines, "```", ""]


def reception(recordings: list[Recording]) -> list[str]:
    rows = []
    for rec in recordings:
        times = [t for t, _ in rec.all_rows()]
        gaps = [b - a for a, b in zip(times, times[1:])]
        seconds = (times[-1] - times[0]) / 1000 if len(times) > 1 else 0
        rows.append(
            [
                rec.path.stem,
                str(len(times)),
                num(seconds, 1),
                num(len(times) / seconds if seconds else math.nan, 1),
                num(median(gaps) if gaps else math.nan),
                num(max(gaps) if gaps else math.nan),
                str(rec.meta.get("invalidLines", "-")),
            ]
        )
    return [
        "## 수신 상태",
        "",
        "프레임 간격은 PC가 받은 시각 기준이다. 펌웨어 목표는 50ms다.",
        "",
        *table(["기록", "프레임", "길이(초)", "초당 프레임", "간격 중앙값(ms)", "최대 간격(ms)", "버린 줄"], rows),
    ]


def zero_section(recordings: list[Recording]) -> tuple[list[str], list[float]]:
    rows: Rows = [row for rec in recordings for row in rec.window("rest")]
    if not rows:
        return ["## 무부하", "", "기록이 없다. 아래 계산은 무부하 값을 0으로 둔다.", ""], [0.0] * CHANNEL_COUNT
    mean, std = means(rows), stds(rows)
    body = [[f"C{c}", num(mean[c], 1), num(std[c], 1), str(max(column(rows, c)))] for c in CHANNELS]
    return [
        "## 무부하 (빈 의자)",
        "",
        f"기록 {len(recordings)}개, {len(rows)}프레임. 값은 ADC(0~4095)다.",
        "",
        *table(["채널", "평균", "표준편차", "최댓값"], body),
    ], mean


def press_section(recordings: dict[int, list[Recording]]) -> list[str]:
    if not recordings:
        return ["## 센서별 가압", "", "기록이 없다.", ""]
    body, rises = [], {}
    for channel in sorted(recordings):
        per_rep, backs, holds, tops, leaks, peak = [], [], [], [], [], 0
        for rec in recordings[channel]:
            rest = means(rec.window("rest", skip_tail_ms=500))
            load_rows = rec.window("load", skip_head_ms=1500, skip_tail_ms=500)
            load = means(load_rows)
            rise = [load[c] - rest[c] for c in CHANNELS]
            per_rep.append(rise[channel])
            holds.append(stds(load_rows)[channel])
            backs.append(means(rec.window("release", last_ms=1000))[channel] - rest[channel])
            other = max((c for c in CHANNELS if c != channel), key=lambda c: rise[c])
            if rise[other] > rise[channel] and rise[other] >= MIN_RISE:
                tops.append(other)
            leaks.append((rise[other] / rise[channel] * 100 if rise[channel] >= MIN_RISE else math.nan, other))
            peak = max(peak, max(column(rec.window("load"), channel), default=0))
        rise_mean = fmean(per_rep)
        spread = pstdev(per_rep) / rise_mean * 100 if len(per_rep) > 1 and rise_mean > 0 else math.nan
        leak, leak_channel = max(leaks, key=lambda x: -1 if math.isnan(x[0]) else x[0])
        wrong = sorted(set(tops))
        notes = []
        if rise_mean < MIN_RISE:
            notes.append("무반응")
        if peak >= SATURATED:
            notes.append("포화")
        if not wrong:
            rises[channel] = rise_mean
        else:
            notes.append("다른 채널이 더 반응: " + ", ".join(f"C{t}" for t in wrong))
        body.append(
            [
                f"C{channel}",
                str(len(per_rep)),
                num(rise_mean),
                num(spread, 1),
                num(fmean(holds), 1),
                num(fmean(backs)),
                f"{num(leak)}% (C{leak_channel})" if not math.isnan(leak) else "-",
                str(peak),
                ", ".join(notes) or "",
            ]
        )
    lines = [
        "## 센서별 가압 (같은 물건)",
        "",
        "- 반응: 올린 동안의 평균에서 올리기 전 평균을 뺀 값.",
        "- 반복 편차: 같은 센서를 여러 번 잰 반응의 표준편차 ÷ 평균.",
        "- 유지 흔들림: 올려 둔 동안의 표준편차.",
        "- 복귀 차이: 치운 뒤 마지막 1초 평균에서 올리기 전 평균을 뺀 값. 0에 가까우면 원래대로 돌아온 것이다.",
        "- 옆 센서: 다른 채널 중 가장 많이 오른 채널의 반응 ÷ 이 채널의 반응.",
        "",
        *table(
            ["채널", "횟수", "반응", "반복 편차(%)", "유지 흔들림", "복귀 차이", "옆 센서", "최댓값", "표시"],
            body,
        ),
    ]
    alive = [r for r in rises.values() if r >= MIN_RISE]
    if len(alive) > 1:
        lines += [
            f"제 채널이 가장 크게 반응한 센서 {len(alive)}개의 반응은 {num(min(alive))}~{num(max(alive))}이다. "
            f"가장 큰 센서가 가장 작은 센서의 {max(alive) / min(alive):.1f}배이고, "
            f"센서 간 편차(표준편차 ÷ 평균)는 {pstdev(alive) / fmean(alive) * 100:.0f}%다.",
            "",
        ]
    return lines


def posture_section(recordings: dict[str, dict[str, list[Recording]]], zero: list[float]) -> list[str]:
    if not recordings:
        return ["## 자세별", "", "기록이 없다.", ""]
    lines = [
        "## 자세별",
        "",
        f"앉고 2초 뒤부터의 값이다. 반응 센서는 무부하 평균보다 {ACTIVE} 이상 높은 센서, "
        f"포화 센서는 값이 {SATURATED} 이상인 프레임이 10%를 넘는 센서다. 채널별 평균은 C0부터 네 개씩 채널 순서로 적는다.",
        "",
    ]
    for subject in sorted(recordings):
        label_mean: dict[str, list[float]] = {}
        reseat: dict[str, float] = {}
        body = []
        for label in sorted(recordings[subject]):
            reps = [means(rec.window("hold", skip_head_ms=2000)) for rec in recordings[subject][label]]
            rows: Rows = [row for rec in recordings[subject][label] for row in rec.window("hold", skip_head_ms=2000)]
            mean = [fmean(rep[c] for rep in reps) for c in CHANNELS]
            label_mean[label] = mean
            if len(reps) > 1:
                reseat[label] = fmean(distance(a, b) for a, b in combinations(reps, 2))
            wobble = fmean(fmean(stds(rec.window("hold", skip_head_ms=2000))) for rec in recordings[subject][label])
            saturated = sum(1 for c in CHANNELS if sum(v >= SATURATED for v in column(rows, c)) >= len(rows) * 0.1)
            body.append(
                [
                    label,
                    str(len(reps)),
                    str(sum(1 for c in CHANNELS if mean[c] - zero[c] >= ACTIVE)),
                    str(saturated),
                    num(sum(mean)),
                    num(wobble, 1),
                    num(reseat.get(label, math.nan)),
                ]
            )
        lines += [
            f"### {subject}",
            "",
            *table(["자세", "횟수", "반응 센서", "포화 센서", "16개 합", "유지 흔들림", "다시 앉기 차이"], body),
        ]
        for label, mean in label_mean.items():
            lines += [f"{label} 채널별 평균:", "", *grid(mean)]
        pairs = []
        for a, b in combinations(sorted(label_mean), 2):
            between = distance(label_mean[a], label_mean[b])
            within = fmean(reseat[x] for x in (a, b) if x in reseat) if (a in reseat or b in reseat) else math.nan
            pairs.append([f"{a}–{b}", num(between), num(within), num(between / within if within else math.nan, 1)])
        if pairs:
            lines += [
                "자세 간 차이는 두 자세의 채널별 평균 16개 사이의 거리, 다시 앉기 차이는 같은 자세를 다시 앉아 잰 것끼리의 거리다. "
                "비율이 1 이하면 자세 차이가 다시 앉을 때 생기는 차이보다 작다.",
                "",
                *table(["자세 쌍", "자세 간 차이", "다시 앉기 차이", "비율"], pairs),
            ]
    return lines


def drift_section(recordings: dict[str, list[Recording]], zero: list[float]) -> list[str]:
    if not recordings:
        return ["## 장시간", "", "기록이 없다.", ""]
    lines = ["## 장시간 (기준 자세로 가만히)", ""]
    for subject in sorted(recordings):
        for rec in recordings[subject]:
            rows = rec.window("hold", skip_head_ms=2000)
            if len(rows) < 2:
                continue
            span = rows[-1][0] - rows[0][0]
            part = min(60_000, span // 5)
            first = means([r for r in rows if r[0] <= rows[0][0] + part])
            last = means([r for r in rows if r[0] >= rows[-1][0] - part])
            body = [
                [
                    f"C{c}",
                    num(first[c]),
                    num(last[c]),
                    num(last[c] - first[c]),
                    num((last[c] - first[c]) / first[c] * 100, 1) if first[c] - zero[c] >= ACTIVE else "-",
                ]
                for c in CHANNELS
            ]
            total = (sum(last) - sum(first)) / sum(first) * 100 if sum(first) else math.nan
            lines += [
                f"### {rec.path.stem}",
                "",
                f"길이 {span / 1000:.0f}초. 처음 {part / 1000:.0f}초와 마지막 {part / 1000:.0f}초의 평균을 비교한다. "
                f"16개 합은 {num(total, 1)}% 변했다. 변화율은 반응 센서만 적는다.",
                "",
                *table(["채널", "처음", "마지막", "변화", "변화율(%)"], body),
            ]
    return lines


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="FSR 측정 시험 기록을 요약해 report.md를 쓴다.")
    parser.add_argument("run", type=Path, help="기록 묶음 폴더. 예: recordings/2026-11-10")
    args = parser.parse_args()
    if not args.run.is_dir():
        raise SystemExit(f"폴더가 없습니다: {args.run}")

    everything: list[Recording] = []
    zeros: list[Recording] = []
    presses: dict[int, list[Recording]] = defaultdict(list)
    postures: dict[str, dict[str, list[Recording]]] = defaultdict(lambda: defaultdict(list))
    drifts: dict[str, list[Recording]] = defaultdict(list)
    for path in sorted(args.run.glob("*.csv")):
        match = NAME.fullmatch(path.stem)
        if not match:
            print(f"이름을 알 수 없어 건너뜀: {path.name}")
            continue
        rec = Recording(path)
        everything.append(rec)
        if match["zero"]:
            zeros.append(rec)
        elif match["channel"]:
            presses[int(match["channel"])].append(rec)
        elif match["label"]:
            postures[match["psubject"]][match["label"]].append(rec)
        else:
            drifts[match["dsubject"]].append(rec)
    if not everything:
        raise SystemExit(f"기록(csv)이 없습니다: {args.run}")

    zero_lines, zero = zero_section(zeros)
    lines = [
        f"# FSR 측정 시험 결과: {args.run.name}",
        "",
        "값은 ADC 원시값(0~4095)이다. kg이나 Pa로 바꾸지 않는다.",
        "",
        *reception(everything),
        *zero_lines,
        *press_section(presses),
        *posture_section(postures, zero),
        *drift_section(drifts, zero),
    ]
    out = args.run / "report.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"기록 {len(everything)}개를 읽었습니다 → {out}")


if __name__ == "__main__":
    main()
