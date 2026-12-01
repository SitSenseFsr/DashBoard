"""13-sensor seat (posture-server ``seeds/sensor_layout_seat13.json``): posture recordings from
``/ws/live``, augmentation of the training subjects, and a leave-one-subject-out test.

A recording is the JSONL that a ws-live recorder writes: one ``frame`` message per line (20 Hz,
``raw`` = 16 ADC channels, or 32 with the backrest MUX) with a ``_label`` added, e.g.
``P0_upright`` or ``cross_R``.

Samples are 0.5 s windows (median of 10 frames). Features, per window:

* ``x``: the 13 wired channels / 4095
* ``d``: ``x`` minus the same person's upright reference (mean of the first ``REF_FRAMES`` of the
  ``P0_upright`` recording), like the dashboard avatar's settle reference

Augmentation makes synthetic copies of a training subject from its raw frames, so the copy's
reference is recomputed from its own upright frames:

* mirror: swap left and right channels (the layout is symmetric) and the side labels
  (P3 <-> P4, XR <-> XL)
* load: readings become a load (``augment.weight.to_load``), clipped readings get a hidden load
  above the clip, then the load is scaled per copy (body weight, contact) and per channel
  (sensor sensitivity, taping) and goes back to ADC; plus a small per-frame noise
* dead: with ``dead_prob`` one channel of the copy reads 0 throughout (a lost contact)

Synthetic copies are only ever used for training; every test is on a real, held-out person.
"""

from __future__ import annotations

import json
import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score

from posture_eval.augment.weight import ADC_MAX, SAT_LEVEL, to_adc, to_load
from posture_eval.models.zoo import make_model

# Wired channels and their mirror partner (sitter's left <-> right). C1, C6, C14 sit on the
# centre column. C10, C13, C15 are not wired.
CHANNELS = (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14)
MIRROR = {7: 12, 4: 11, 2: 9, 5: 8, 0: 3, 1: 1, 6: 6, 14: 14}
MIRROR.update({v: k for k, v in list(MIRROR.items())})

# Recording label -> class. XR / XL = right / left leg crossed over.
CLASSES = {
    "P0_upright": "P0",
    "P1_forward": "P1",
    "P2_back": "P2",
    "P3_left": "P3",
    "P4_right": "P4",
    "cross_R": "XR",
    "cross_L": "XL",
}
CLASS_ORDER = ["P0", "P1", "P2", "P3", "P4", "XR", "XL"]
MIRROR_CLASS = {"P3": "P4", "P4": "P3", "XR": "XL", "XL": "XR"}

WINDOW = 10  # frames per sample (0.5 s at 20 Hz)
REF_FRAMES = 60  # first 3 s of the upright recording


@dataclass(frozen=True)
class Seat13Augment:
    copies: int = 20  # synthetic copies per training subject (before mirroring)
    mirror: bool = True
    load: bool = True
    seed: int = 0
    rho: float = 0.95
    weight_sigma: float = 0.25  # lognormal, whole copy
    sensor_sigma: float = 0.2  # lognormal, per channel
    sat_headroom: float = 2.5  # hidden load of a clipped reading: clip level x U(1, this)
    noise_adc: float = 20.0
    dead_prob: float = 0.15


Recording = dict[str, np.ndarray]  # recording label -> frames x 16 raw ADC


def read_recording(path: Path) -> Recording:
    """Frames per label from a ws-live JSONL recording. Labels outside CLASSES are skipped.
    Only the seat MUX (C0~C15) is kept; 32-channel recordings also carry the backrest."""
    by: dict[str, list[list[float]]] = {}
    with path.open(encoding="utf-8") as f:
        for line in f:
            m = json.loads(line)
            if m.get("type") == "frame" and m.get("_label") in CLASSES:
                by.setdefault(m["_label"], []).append([float(x) for x in m["raw"][:16]])
    if "P0_upright" not in by:
        raise ValueError(f"{path}: no P0_upright frames (needed for the reference)")
    return {k: np.asarray(v) for k, v in by.items()}


def mirror_recording(rec: Recording) -> Recording:
    """Left <-> right channel swap, with the side labels swapped too."""
    perm = list(range(16))
    for a, b in MIRROR.items():
        perm[a] = b
    out: Recording = {}
    for label, frames in rec.items():
        cls = CLASSES[label]
        target = MIRROR_CLASS.get(cls, cls)
        new_label = next(k for k, v in CLASSES.items() if v == target)
        out[new_label] = frames[:, perm]
    return out


def load_copy(rec: Recording, rng: np.random.Generator, p: Seat13Augment) -> Recording:
    """One synthetic person: hidden loads for clipped readings, body/sensor gains, noise, a dead
    channel. The same draws apply to every label, as they would for one person on one seat."""
    gain = math.exp(rng.normal(0, p.weight_sigma)) * np.exp(rng.normal(0, p.sensor_sigma, 16))
    headroom = rng.uniform(1.0, p.sat_headroom, 16)
    dead = int(rng.choice(CHANNELS)) if rng.random() < p.dead_prob else None
    clip_load = to_load(ADC_MAX, p.rho)
    out: Recording = {}
    for label, frames in rec.items():
        new = np.empty_like(frames)
        for i, row in enumerate(frames):
            for c in range(16):
                adc = row[c]
                if adc <= 0:
                    new[i, c] = 0.0
                    continue
                load = clip_load * headroom[c] if adc >= SAT_LEVEL else to_load(adc, p.rho)
                v = to_adc(load * gain[c], p.rho) + rng.normal(0, p.noise_adc)
                new[i, c] = min(float(ADC_MAX), max(0.0, v))
        if dead is not None:
            new[:, dead] = 0.0
        out[label] = new
    return out


def augment_subject(rec: Recording, p: Seat13Augment) -> list[Recording]:
    """The real recording first, then its synthetic variants (training only)."""
    rng = np.random.default_rng(p.seed)
    base = [rec, mirror_recording(rec)] if p.mirror else [rec]
    out = list(base)
    if p.load:
        for _ in range(p.copies):
            for b in base:
                out.append(load_copy(b, rng, p))
    return out


def reference(upright_frames: np.ndarray) -> np.ndarray:
    """A person's upright reference (13 channels, 0~1) from raw 16-channel frames."""
    return upright_frames[:REF_FRAMES, list(CHANNELS)].mean(axis=0) / ADC_MAX


def window_features(frames: np.ndarray, ref: np.ndarray) -> np.ndarray:
    """One 0.5 s window of raw 16-channel frames -> [x, d]. The live classifier uses this too."""
    x = np.median(frames[:, list(CHANNELS)], axis=0) / ADC_MAX
    return np.concatenate([x, x - ref])


def samples(rec: Recording) -> tuple[np.ndarray, list[str]]:
    """0.5 s windows of one person -> features [x, d] and classes."""
    ref = reference(rec["P0_upright"])
    xs: list[np.ndarray] = []
    ys: list[str] = []
    for label, frames in rec.items():
        for i in range(0, len(frames) - WINDOW + 1, WINDOW):
            xs.append(window_features(frames[i : i + WINDOW], ref))
            ys.append(CLASSES[label])
    return np.asarray(xs), ys


def feature_columns(input_config: str) -> slice:
    """A = values only, B = change from the person's upright, C = both."""
    n = len(CHANNELS)
    return {"A": slice(0, n), "B": slice(n, 2 * n), "C": slice(0, 2 * n)}[input_config]


def loso(
    recordings: dict[str, Recording],
    models: Sequence[str],
    augment: Seat13Augment | None,
    input_config: str = "C",
) -> list[dict]:
    """Train on everyone but one (plus their synthetic copies), test on that person."""
    cols = feature_columns(input_config)
    real = {s: samples(r) for s, r in recordings.items()}
    train_sets: dict[str, list[tuple[np.ndarray, list[str]]]] = {}
    for s, r in recordings.items():
        copies = augment_subject(r, augment) if augment else [r]
        train_sets[s] = [samples(c) for c in copies]
    rows = []
    for held_out in recordings:
        parts = [xy for s in recordings if s != held_out for xy in train_sets[s]]
        x_tr = np.vstack([x for x, _ in parts])[:, cols]
        y_tr = [y for _, ys in parts for y in ys]
        x_te, y_te = real[held_out]
        x_te = x_te[:, cols]
        for name in models:
            pred = make_model(name).fit(x_tr, y_tr).predict(x_te)
            present = [c for c in CLASS_ORDER if c in set(y_te)]
            recall = {
                c: float(np.mean([p == c for p, t in zip(pred, y_te, strict=True) if t == c]))
                for c in present
            }
            rows.append({
                "held_out": held_out,
                "model": name,
                "n_train": len(y_tr),
                "n_test": len(y_te),
                "accuracy": float(accuracy_score(y_te, pred)),
                "macro_f1": float(f1_score(y_te, pred, labels=present, average="macro")),
                "recall": recall,
                "confusion_matrix": confusion_matrix(y_te, pred, labels=CLASS_ORDER).tolist(),
            })
    return rows


def fit_all(
    recordings: dict[str, Recording],
    model: str,
    augment: Seat13Augment | None,
    input_config: str = "C",
):
    """Train one model on every given person (and their synthetic copies)."""
    cols = feature_columns(input_config)
    parts = []
    for rec in recordings.values():
        for copy in augment_subject(rec, augment) if augment else [rec]:
            parts.append(samples(copy))
    x = np.vstack([x for x, _ in parts])[:, cols]
    y = [c for _, ys in parts for c in ys]
    return make_model(model).fit(x, y), len(y)


def save_model(estimator, path: Path, *, model: str, input_config: str, n_subjects: int,
               n_train: int, augment: Seat13Augment | None) -> None:
    """joblib file with the fitted model and what a live classifier needs to build its input."""
    import joblib

    path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({
        "estimator": estimator,
        "model": model,
        "input_config": input_config,
        "channels": list(CHANNELS),
        "window_frames": WINDOW,
        "ref_frames": REF_FRAMES,
        "classes": list(estimator.classes_),
        "n_subjects": n_subjects,
        "n_train": n_train,
        "augment": None if augment is None else augment.__dict__,
    }, path)


def mean_by_model(rows: Iterable[dict]) -> dict[str, dict[str, float]]:
    out: dict[str, dict[str, list[float]]] = {}
    for r in rows:
        m = out.setdefault(r["model"], {"accuracy": [], "macro_f1": []})
        m["accuracy"].append(r["accuracy"])
        m["macro_f1"].append(r["macro_f1"])
    return {k: {n: float(np.mean(v)) for n, v in m.items()} for k, m in out.items()}
