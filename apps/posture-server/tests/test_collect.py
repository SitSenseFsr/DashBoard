import csv
import hashlib

import pytest

from posture_server.cli.main import build_parser
from posture_server.collect.output import (
    check_subject,
    existing_session_ids,
    write_session,
)
from posture_server.collect.protocol import WARN_NO_DATA, WARN_STOOD_UP, Collector, build_steps
from posture_server.collect.runner import Hooks, run_collection
from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.layout import load_layout

LAYOUT = load_layout()
SEAT = LAYOUT.seat
SEATED = summarize_second([[2000] * 16], SEAT, 16, 0.6)
STOOD = summarize_second([[0] * 16], SEAT, 16, 0.6)
NO_FRAMES = summarize_second([], SEAT, 16, 0.6)


def feed_all(collector, summaries, start_ms=1000):
    results = []
    for i, s in enumerate(summaries):
        r = collector.feed(start_ms + i * 1000, s)
        if r is not None:
            results.append(r)
    return results


def test_steps_hold_p0_to_p5_in_each_round():
    steps = build_steps(2)
    assert [s.label for s in steps] == ["P0", "P1", "P2", "P3", "P4", "P5"] * 2
    assert [s.round for s in steps] == [1] * 6 + [2] * 6


def test_step_is_measured_after_the_preparation_seconds():
    c = Collector(build_steps(1), prep_seconds=2, measure_seconds=3)
    assert feed_all(c, [SEATED] * 2) == []
    assert c.state == "measuring"
    results = feed_all(c, [SEATED] * 3, start_ms=10_000)
    assert len(results) == 1
    assert results[0].step.label == "P0"
    assert [t for t, _ in results[0].seconds] == [10_000, 11_000, 12_000]
    assert c.state == "waiting_stand"
    assert c.status().step.label == "P1"  # the next step is announced while waiting


def test_next_step_starts_only_after_standing_up_and_sitting_down():
    c = Collector(build_steps(1), prep_seconds=1, measure_seconds=1)
    assert len(feed_all(c, [SEATED, SEATED])) == 1
    feed_all(c, [SEATED])  # still sitting: nothing new starts
    assert c.state == "waiting_stand"
    feed_all(c, [STOOD, SEATED])
    assert c.state == "measuring"
    assert c.status().step.label == "P1"


def test_standing_up_mid_step_discards_it_and_restarts():
    c = Collector(build_steps(1), prep_seconds=1, measure_seconds=3)
    feed_all(c, [SEATED, SEATED, SEATED, STOOD])
    assert c.state == "waiting_seat"
    assert c.status().warning == WARN_STOOD_UP
    assert c.status().collected == 0
    results = feed_all(c, [SEATED] * 4)
    assert len(results) == 1 and len(results[0].seconds) == 3
    assert c.status().warning is None


def test_seconds_without_frames_do_not_count_and_warn():
    c = Collector(build_steps(1), prep_seconds=1, measure_seconds=2)
    feed_all(c, [SEATED, SEATED, NO_FRAMES])
    assert c.status().collected == 1
    assert c.status().warning == WARN_NO_DATA
    feed_all(c, [SEATED])
    assert c.status().warning is None


def test_collector_finishes_after_the_last_step():
    c = Collector(build_steps(1), prep_seconds=1, measure_seconds=1)
    for _ in range(6):
        feed_all(c, [SEATED, SEATED, STOOD])
    assert c.state == "done"
    assert len(c.results) == 6
    assert c.status().step is None
    assert c.feed(0, SEATED) is None


def test_check_subject_accepts_anonymous_codes_only():
    assert check_subject("U01") == "U01"
    for bad in ("", "홍길동", "U 01", "../x", "a" * 33):
        with pytest.raises(ValueError):
            check_subject(bad)


def test_write_session_writes_csv_and_manifest_entry(tmp_path):
    rows = [
        {"t_ms": 1000, "x_S01": 0.5, "x_B01": None},
        {"t_ms": 2000, "x_S01": 0.25, "x_B01": None},
    ]
    path = write_session(tmp_path, "manifest.yaml", "U01", "P1", 2, rows)
    assert path == tmp_path / "raw" / "U01-P1-2.csv"
    with open(path, encoding="utf-8", newline="") as f:
        assert list(csv.reader(f)) == [
            ["t_ms", "x_S01", "x_B01"],
            ["1000", "0.5", ""],
            ["2000", "0.25", ""],
        ]
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert (tmp_path / "manifest.yaml").read_text(encoding="utf-8") == (
        "version: 1\nsessions:\n"
        "  - session_id: U01-P1-2\n"
        "    subject_id: U01\n"
        "    label: P1\n"
        "    file: raw/U01-P1-2.csv\n"
        f"    sha256: {digest}\n"
    )


def test_manifest_is_appended_to_and_refuses_duplicates(tmp_path):
    rows = [{"t_ms": 1000, "x_S01": 0.5}]
    write_session(tmp_path, "manifest.yaml", "U01", "P0", 1, rows)
    write_session(tmp_path, "manifest.yaml", "U02", "P0", 1, rows)
    manifest = tmp_path / "manifest.yaml"
    assert existing_session_ids(manifest) == {"U01-P0-1", "U02-P0-1"}
    assert manifest.read_text(encoding="utf-8").count("version: 1") == 1
    with pytest.raises(FileExistsError):
        write_session(tmp_path, "manifest.yaml", "U01", "P0", 1, rows)


class Sitter:
    """Sits still until asked to stand up, then stays away for two seconds."""

    def __init__(self):
        self.standing = 0
        self.t = 0

    def seconds(self):
        while True:
            self.t += 1000
            if self.standing > 0:
                self.standing -= 1
                yield self.t, STOOD
            else:
                yield self.t, SEATED

    def hooks(self):
        def stand():
            self.standing = 2

        return Hooks(on_stand=stand)


def run(tmp_path, sitter, **kwargs):
    return run_collection(
        sitter.seconds(),
        LAYOUT,
        "U01",
        tmp_path,
        rounds=1,
        prep_seconds=1,
        measure_seconds=2,
        calibration_seconds=2,
        hooks=sitter.hooks(),
        **kwargs,
    )


def test_run_collection_writes_one_session_per_step(tmp_path):
    written = run(tmp_path, Sitter())
    assert [p.name for p in written] == [f"U01-P{i}-1.csv" for i in range(6)]
    assert existing_session_ids(tmp_path / "manifest.yaml") == {p.stem for p in written}
    with open(written[0], encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 2
    assert list(rows[0])[:3] == ["t_ms", "x_S01", "x_S02"]
    assert float(rows[0]["x_S01"]) == pytest.approx(2000 / 4095, abs=1e-6)
    assert float(rows[0]["d_S01"]) == pytest.approx(0.0, abs=1e-6)  # Baseline == this posture
    assert rows[0]["x_B01"] == "" and rows[0]["f3"] == "" and rows[0]["df3"] == ""
    assert rows[0]["f1"] != "" and rows[0]["df1"] != ""


def test_run_collection_refuses_a_subject_already_in_the_manifest(tmp_path):
    run(tmp_path, Sitter())
    with pytest.raises(FileExistsError, match="U01"):
        run(tmp_path, Sitter())


def test_run_collection_fails_when_the_input_ends_early(tmp_path):
    sitter = Sitter()
    short = iter([next(sitter.seconds()) for _ in range(1)])
    with pytest.raises(RuntimeError, match="Calibration"):
        run_collection(short, LAYOUT, "U01", tmp_path, rounds=1, calibration_seconds=2)


def test_parser_has_collect_command():
    args = build_parser().parse_args(["collect", "--subject", "U01", "--out", "datasets"])
    assert args.command == "collect"
    assert (args.rounds, args.prep_sec, args.measure_sec, args.calibration_sec) == (2, 5, 30, 30)
