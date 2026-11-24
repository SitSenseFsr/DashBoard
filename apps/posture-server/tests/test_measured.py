"""Measured-seconds CSV: reader, import-raw, replay playlist and frames."""

import csv
import random
import statistics
import time
from types import SimpleNamespace

import pytest

from posture_server.adapters.measured.reader import calibration_seconds, read_measured
from posture_server.adapters.measured.replay import (
    FRAMES_PER_SECOND,
    GAP_SECONDS,
    ReplaySource,
    frames_of,
    playlist,
    seat_participants,
)
from posture_server.baseline.model import Baseline
from posture_server.cli.main import main
from posture_server.collect.raw_import import baseline_of, import_trials
from posture_server.sensors.layout import load_layout

HEADER = ["participant_id", "session_id", "trial_id", "posture", "second", "sample_count"]


def write_csv(path, people=("U01",), seconds=4, postures=("upright", "lean_left", "lean_right")):
    """Made-up readings: leaning moves load between the left (col 0-1) and right columns."""
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(HEADER + [f"C{k}" for k in range(16)])
        for person in people:
            for posture in postures:
                for s in range(1, seconds + 1):
                    values = []
                    for k in range(16):
                        left = k % 4 < 2
                        shift = {"lean_left": 900, "lean_right": -900}.get(posture, 0)
                        values.append(2000 + (shift if left else -shift) + s)
                    values[5] = 4095.0
                    values[10] = 0.0
                    w.writerow([person, "S01", f"{person}-{posture}", posture, s, 20, *values])
    return path


def test_reader_groups_seconds_into_labelled_trials(tmp_path):
    trials = read_measured(write_csv(tmp_path / "m.csv", people=("U01", "U02")))
    assert [(t.participant, t.label) for t in trials] == [
        ("U01", "P0"),
        ("U01", "P3"),
        ("U01", "P4"),
        ("U02", "P0"),
        ("U02", "P3"),
        ("U02", "P4"),
    ]
    assert len(trials[0].seconds) == 4 and len(trials[0].seconds[0]) == 16
    assert trials[0].seconds[0][5] == 4095 and trials[0].seconds[0][10] == 0
    assert len(calibration_seconds(trials[:3])) == 4


@pytest.mark.parametrize(
    ("column", "value", "message"),
    [
        ("posture", "handstand", "unknown posture"),
        ("C3", "5000", "0..4095"),
        ("participant_id", "홍길동", "subject"),
    ],
)
def test_reader_names_the_bad_line(tmp_path, column, value, message):
    path = write_csv(tmp_path / "m.csv")
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    rows[1][column] = value
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    with pytest.raises(ValueError, match=f"m.csv:3.*{message}"):
        read_measured(path)


def test_import_raw_writes_training_data(tmp_path):
    layout = load_layout()
    trials = read_measured(write_csv(tmp_path / "m.csv", people=("U01", "AUG-W050-01")))
    out = tmp_path / "ds"
    assert import_trials(trials, layout, out) == 6
    manifest = (out / "manifest.yaml").read_text(encoding="utf-8")
    assert "session_id: U01-P3-1" in manifest and "subject_id: AUG-W050-01" in manifest
    rows = list(csv.DictReader((out / "raw" / "U01-P3-1.csv").open(encoding="utf-8")))
    assert len(rows) == 4 and rows[0]["x_S06"] == "1.0" and rows[0]["x_B01"] == ""
    assert float(rows[0]["df1"]) > 0.3  # leaning left: left columns heavier than at Baseline
    p0 = list(csv.DictReader((out / "raw" / "U01-P0-1.csv").open(encoding="utf-8")))
    assert abs(float(p0[0]["df1"])) < 0.01  # the Baseline seconds themselves


def test_import_raw_needs_a_reference_posture(tmp_path):
    trials = read_measured(write_csv(tmp_path / "m.csv", postures=("lean_left",)))
    with pytest.raises(ValueError, match="no reference posture"):
        baseline_of(trials, load_layout(), 0.6)


def test_cli_import_raw(tmp_path, capsys):
    main(["import-raw", str(tmp_path / "ds"), str(write_csv(tmp_path / "m.csv"))])
    assert "1 participants, 3 sessions" in capsys.readouterr().out


def test_playlist_order_hold_and_gap(tmp_path):
    trials = read_measured(write_csv(tmp_path / "m.csv", people=("U01", "U02")))
    segments = playlist(trials, hold=2, participants=["U02"])
    assert [(s.participant, s.label, len(s.seconds)) for s in segments] == [
        ("U02", "P0", 8),
        ("U02", "P3", 8),
        ("U02", "P4", 8),
        ("U02", None, GAP_SECONDS),
    ]
    assert set(segments[-1].seconds) == {tuple([0] * 16)}
    with pytest.raises(ValueError, match="not in the file"):
        playlist(trials, participants=["U09"])


def test_frames_keep_the_second_median_and_exact_extremes():
    prev = tuple([1000] * 16)
    row = tuple([0, 4095, *[2500] * 14])
    frames = frames_of(prev, row, random.Random(0))
    assert len(frames) == FRAMES_PER_SECOND
    medians = [statistics.median(f[k] for f in frames) for k in range(16)]
    assert medians[0] == 0 and medians[1] == 4095
    assert all(abs(m - 2500) <= 3 for m in medians[2:])
    assert frames[0][2] < frames[-1][2]  # glides in from the previous second


def test_replay_source_notes_who_is_playing(tmp_path):
    trials = read_measured(write_csv(tmp_path / "m.csv", seconds=1, postures=("upright",)))
    source = ReplaySource(playlist(trials, hold=1))
    seated = []
    source.on_person = seated.append
    frames = []
    source.start(frames.append)
    try:
        deadline = time.time() + 4
        while len(frames) < FRAMES_PER_SECOND and time.time() < deadline:
            time.sleep(0.05)
    finally:
        source.stop()
    assert seated[0] == "U01" and len(frames) >= FRAMES_PER_SECOND
    notes = [source.second_note(s * 1000) for s in list(source._notes)]
    assert {"participant": "U01", "posture": "P0"} in notes


def test_seating_a_replayed_participant_confirms_the_seat():
    calls = []
    monitor = SimpleNamespace(
        user_id=1,
        baseline_changed=lambda uid: calls.append("baseline"),
        confirm=lambda: calls.append("confirm"),
    )
    store = SimpleNamespace(update_user=lambda uid, **kw: None, insert_baseline=lambda b, at: None)
    hub = SimpleNamespace(monitor=monitor, run_soon=lambda fn: fn())
    source = SimpleNamespace(on_person=None)
    baseline = Baseline(0, {}, {}, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0)
    seat_participants(source, hub, store, {"U01": baseline})
    source.on_person("U01")
    assert calls == ["baseline", "confirm"]
