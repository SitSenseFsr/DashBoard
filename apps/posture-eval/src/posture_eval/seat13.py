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

Augmentation v2 (2026-12-04) adds opt-in options on top of v1. Any of them, or ``vectorized``,
switches to ``augment_subject_v2``: the same v1 draws (gains, clip headroom, dead channel, noise)
computed on whole arrays, with every option drawing from its own random stream so switching one
option on does not change the others' draws. With every v2 option off, the v1 path above runs
unchanged, draw for draw.

* flaky: with ``flaky_prob`` one channel of the copy reads 0 during part of one posture, only
  during the upright (where the reference is taken), or everywhere but the upright
* ref_jitter: the copy's reference is a random 3 s of its upright instead of the first 3 s
* intensity: per posture (not upright) the load moves from the copy's mean upright load by
  alpha ~ U(1 - intensity, 1 + intensity) times as much
* mixup: with ``mixup_prob`` the copy blends the person with another training person of the same
  fold, lambda : 1 - lambda in the load domain (one lambda for every posture, so the reference
  is blended too)
* gradient: a smooth log-gain along the seat, ``a * row`` (front-back, a ~ N(0, gradient_sigma))
  plus a small left-right term
* overlap: training windows every 5 frames instead of 10 (the test stays at 10)

Synthetic copies are only ever used for training; every test is on a real, held-out person.
"""

from __future__ import annotations

import json
import math
import zlib
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score

from posture_eval.augment.weight import (
    ADC_MAX,
    SAT_LEVEL,
    to_adc,
    to_adc_array,
    to_load,
    to_load_array,
)
from posture_eval.models.zoo import make_model

# Wired channels and their mirror partner (sitter's left <-> right). C1, C6, C14 sit on the
# centre column. C10, C13, C15 are not wired.
CHANNELS = (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14)
MIRROR = {7: 12, 4: 11, 2: 9, 5: 8, 0: 3, 1: 1, 6: 6, 14: 14}
MIRROR.update({v: k for k, v in list(MIRROR.items())})
# (row, col) on the 5x5 seat grid (sensor_layout_seat13.json): row 0 = front (knees),
# col 0 = the sitter's left.
SEAT_POS = {0: (4, 1), 1: (4, 2), 2: (2, 0), 3: (4, 3), 4: (1, 0), 5: (3, 0), 6: (0, 2),
            7: (0, 0), 8: (3, 4), 9: (2, 4), 11: (1, 4), 12: (0, 4), 14: (2, 2)}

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
    # v2 options (augment_subject_v2). All off = the v1 path, draw for draw.
    vectorized: bool = False  # v2 engine even with every option below off
    flaky_prob: float = 0.0
    ref_jitter: bool = False
    intensity: float = 0.0  # alpha ~ U(1 - intensity, 1 + intensity)
    mixup_prob: float = 0.0
    mixup_lambda: tuple[float, float] = (0.3, 0.7)
    gradient_sigma: float = 0.0  # front-back log-gain per seat row
    gradient_lr_sigma: float = 0.05  # left-right, only with gradient_sigma > 0
    overlap: bool = False

    @property
    def v2(self) -> bool:
        return (self.vectorized or self.flaky_prob > 0 or self.ref_jitter or self.intensity > 0
                or self.mixup_prob > 0 or self.gradient_sigma > 0 or self.overlap)


# Augmentation v2 as chosen on 8-person leave-one-subject-out (README "2026-12-04 결과").
V2_RECIPE: dict = {"vectorized": True}  # TODO filled after selection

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


# Separate random streams of augment_subject_v2, so one option does not shift another's draws.
_BASE, _FLAKY, _INTENSITY, _MIXUP, _GRADIENT, _REF = range(6)
OVERLAP_STRIDE = 5  # training windows every 0.25 s with ``overlap``


def _stream(p: Seat13Augment, key: str, which: int) -> np.random.Generator:
    return np.random.default_rng([p.seed, zlib.crc32(key.encode()), which])


def _hidden_load(frames: np.ndarray, headroom: np.ndarray, rho: float) -> np.ndarray:
    """Readings -> load; clipped readings get clip load x headroom, 0 stays 0."""
    load = to_load_array(frames, rho)
    load = np.where(frames >= SAT_LEVEL, to_load(ADC_MAX, rho) * headroom, load)
    return np.where(frames <= 0, 0.0, load)


def _gradient_gain(rng: np.random.Generator, p: Seat13Augment) -> np.ndarray:
    a = rng.normal(0, p.gradient_sigma)
    b = rng.normal(0, p.gradient_lr_sigma)
    g = np.ones(16)
    for c, (row, col) in SEAT_POS.items():
        g[c] = math.exp(a * (row - 2) + b * (col - 2))
    return g if p.gradient_sigma > 0 else np.ones(16)


def load_copy_v2(
    rec: Recording,
    p: Seat13Augment,
    rngs: dict[int, np.random.Generator],
    partner: Recording | None = None,
) -> tuple[Recording, int]:
    """One synthetic person (v2): v1's draws on whole arrays plus the v2 options. Returns the
    copy and the first frame of its reference (``ref_jitter``; 0 = the first 3 s)."""
    base = rngs[_BASE]
    gain = math.exp(base.normal(0, p.weight_sigma)) * np.exp(base.normal(0, p.sensor_sigma, 16))
    headroom = base.uniform(1.0, p.sat_headroom, 16)
    dead = int(base.choice(CHANNELS)) if base.random() < p.dead_prob else None

    # every option draws even when off, so its stream stays aligned across settings
    m = rngs[_MIXUP]
    use_mix, lam = m.random() < p.mixup_prob, m.uniform(*p.mixup_lambda)
    grad = _gradient_gain(rngs[_GRADIENT], p)
    f = rngs[_FLAKY]
    flaky = f.random() < p.flaky_prob
    flaky_ch, flaky_mode = int(f.choice(CHANNELS)), int(f.integers(3))
    flaky_label = list(rec)[int(f.integers(len(rec)))]
    flaky_start, flaky_len = f.random(), f.uniform(0.3, 1.0)
    alphas = rngs[_INTENSITY].uniform(1 - p.intensity, 1 + p.intensity, len(rec))
    ref_u = rngs[_REF].random()

    loads: dict[str, np.ndarray] = {}
    for label, frames in rec.items():
        load = _hidden_load(frames, headroom, p.rho)
        if use_mix and partner is not None and label in partner:
            other = _hidden_load(partner[label], headroom, p.rho)
            n = min(len(load), len(other))
            load = lam * load[:n] + (1 - lam) * other[:n]
        loads[label] = load
    if p.intensity > 0 and "P0_upright" in loads:
        ref_load = loads["P0_upright"].mean(axis=0)
        for alpha, label in zip(alphas, rec, strict=True):
            if label != "P0_upright":
                moved = ref_load + alpha * (loads[label] - ref_load)
                loads[label] = np.where(loads[label] > 0, np.maximum(moved, 0.0), 0.0)

    out: Recording = {}
    for label, frames in rec.items():
        load = loads[label]
        noise = base.normal(0, p.noise_adc, frames.shape)[: len(load)]
        new = np.clip(to_adc_array(load * gain * grad, p.rho) + noise, 0.0, float(ADC_MAX))
        new[load <= 0] = 0.0
        if dead is not None:
            new[:, dead] = 0.0
        out[label] = new
    if flaky:
        if flaky_mode == 0:  # part of one posture
            frames = out[flaky_label]
            n = len(frames)
            start = int(flaky_start * n)
            frames[start : start + max(1, int(flaky_len * n)), flaky_ch] = 0.0
        elif flaky_mode == 1:  # only while the reference is taken (the upright)
            out["P0_upright"][:, flaky_ch] = 0.0
        else:  # everywhere but the upright
            for label in out:
                if label != "P0_upright":
                    out[label][:, flaky_ch] = 0.0
    ref_start = 0
    if p.ref_jitter:
        ref_start = int(ref_u * (len(out["P0_upright"]) - REF_FRAMES + 1))
    return out, max(0, ref_start)


def augment_subject_v2(
    rec: Recording, p: Seat13Augment, key: str, partners: Sequence[Recording] = ()
) -> list[tuple[Recording, int]]:
    """v2 counterpart of ``augment_subject``: (copy, reference start) pairs, the real recording
    (and its mirror) first. ``partners`` are the other training people of the same fold (and
    their mirrors) that ``mixup`` may blend with; never the held-out person."""
    rngs = {k: _stream(p, key, k) for k in range(6)}
    base = [rec, mirror_recording(rec)] if p.mirror else [rec]
    out = [(b, 0) for b in base]
    if p.load:
        for _ in range(p.copies):
            for b in base:
                pick = int(rngs[_MIXUP].integers(len(partners))) if partners else 0
                out.append(load_copy_v2(b, p, rngs, partners[pick] if partners else None))
    return out


def reference(upright_frames: np.ndarray) -> np.ndarray:
    """A person's upright reference (13 channels, 0~1) from raw 16-channel frames."""
    return upright_frames[:REF_FRAMES, list(CHANNELS)].mean(axis=0) / ADC_MAX


def window_features(frames: np.ndarray, ref: np.ndarray) -> np.ndarray:
    """One 0.5 s window of raw 16-channel frames -> [x, d]. The live classifier uses this too."""
    x = np.median(frames[:, list(CHANNELS)], axis=0) / ADC_MAX
    return np.concatenate([x, x - ref])


def samples(
    rec: Recording, *, stride: int = WINDOW, ref_start: int = 0
) -> tuple[np.ndarray, list[str]]:
    """0.5 s windows of one person -> features [x, d] and classes. Windows start every
    ``stride`` frames; the reference is the 3 s of upright from frame ``ref_start``. The
    defaults are what every test uses (``window_features`` per window, the first 3 s)."""
    ref = reference(rec["P0_upright"][ref_start:])
    xs: list[np.ndarray] = []
    ys: list[str] = []
    for label, frames in rec.items():
        if len(frames) < WINDOW:
            continue
        win = np.lib.stride_tricks.sliding_window_view(frames[:, list(CHANNELS)], WINDOW, axis=0)
        x = np.median(win[::stride], axis=-1) / ADC_MAX
        xs.append(np.concatenate([x, x - ref], axis=1))
        ys.extend([CLASSES[label]] * len(x))
    return np.vstack(xs), ys


def training_samples(
    rec: Recording,
    augment: Seat13Augment | None,
    key: str = "",
    partners: Sequence[Recording] = (),
) -> tuple[np.ndarray, list[str]]:
    """One training person's samples: the real recording plus its synthetic copies."""
    if augment is None:
        return samples(rec)
    if not augment.v2:
        parts = [samples(c) for c in augment_subject(rec, augment)]
    else:
        stride = OVERLAP_STRIDE if augment.overlap else WINDOW
        parts = [samples(c, stride=stride, ref_start=r)
                 for c, r in augment_subject_v2(rec, augment, key, partners)]
    return np.vstack([x for x, _ in parts]), [c for _, ys in parts for c in ys]


def fold_training_set(
    recordings: dict[str, Recording], train_ids: Sequence[str], augment: Seat13Augment | None
) -> tuple[np.ndarray, list[str]]:
    """Training samples of ``train_ids`` only. Mixup partners come from ``train_ids`` too."""
    parts = []
    for s in train_ids:
        partners: list[Recording] = []
        if augment is not None and augment.mixup_prob > 0:
            for o in train_ids:
                if o != s:
                    partners += [recordings[o], mirror_recording(recordings[o])]
        parts.append(training_samples(recordings[s], augment, s, partners))
    return np.vstack([x for x, _ in parts]), [c for _, ys in parts for c in ys]


def feature_columns(input_config: str) -> slice:
    """A = values only, B = change from the person's upright, C = both."""
    n = len(CHANNELS)
    return {"A": slice(0, n), "B": slice(n, 2 * n), "C": slice(0, 2 * n)}[input_config]


def score(held_out: str, model: str, n_train: int, y_te: list[str], pred) -> dict:
    """One test person's result row."""
    pred = [str(p) for p in pred]
    present = [c for c in CLASS_ORDER if c in set(y_te)]
    recall = {
        c: float(np.mean([p == c for p, t in zip(pred, y_te, strict=True) if t == c]))
        for c in present
    }
    return {
        "held_out": held_out,
        "model": model,
        "n_train": n_train,
        "n_test": len(y_te),
        "accuracy": float(accuracy_score(y_te, pred)),
        "macro_f1": float(f1_score(y_te, pred, labels=present, average="macro")),
        "recall": recall,
        "confusion_matrix": confusion_matrix(y_te, pred, labels=CLASS_ORDER).tolist(),
    }


def _fit_and_test(x_tr, y_tr, tests, models, cols) -> list[dict]:
    rows = []
    for name in models:
        est = make_model(name).fit(x_tr[:, cols], y_tr)
        for held_out, (x_te, y_te) in tests.items():
            rows.append(score(held_out, name, len(y_tr), y_te, est.predict(x_te[:, cols])))
    return rows


def _loso_fold(recordings, held_out, models, augment, cols, cached):
    train_ids = [s for s in recordings if s != held_out]
    if cached is None:
        x_tr, y_tr = fold_training_set(recordings, train_ids, augment)
    else:
        x_tr = np.vstack([cached[s][0] for s in train_ids])
        y_tr = [c for s in train_ids for c in cached[s][1]]
    return _fit_and_test(x_tr, y_tr, {held_out: samples(recordings[held_out])}, models, cols)


def loso(
    recordings: dict[str, Recording],
    models: Sequence[str],
    augment: Seat13Augment | None,
    input_config: str = "C",
    n_jobs: int = 1,
) -> list[dict]:
    """Train on everyone but one (plus their synthetic copies), test on that person (real
    recording only). Folds run in ``n_jobs`` processes. Mixup copies depend on who else is in
    the fold, so with ``mixup_prob`` each fold builds its own training set."""
    cols = feature_columns(input_config)
    cached = None
    if augment is None or augment.mixup_prob <= 0:
        cached = {s: training_samples(r, augment, s) for s, r in recordings.items()}
    if n_jobs == 1:
        folds = [_loso_fold(recordings, h, models, augment, cols, cached) for h in recordings]
    else:
        from joblib import Parallel, delayed

        folds = Parallel(n_jobs=n_jobs)(
            delayed(_loso_fold)(recordings, h, models, augment, cols, cached) for h in recordings
        )
    by_model = {name: i for i, name in enumerate(models)}
    return [r for rows in folds for r in sorted(rows, key=lambda r: by_model[r["model"]])]


def holdout(
    train: dict[str, Recording],
    test: dict[str, Recording],
    models: Sequence[str],
    augment: Seat13Augment | None,
    input_config: str = "C",
) -> list[dict]:
    """Train on ``train`` (plus copies), test each ``test`` person's real recording."""
    overlap = sorted(set(train) & set(test))
    if overlap:
        raise ValueError(f"{overlap} are both training and test people")
    x_tr, y_tr = fold_training_set(train, list(train), augment)
    tests = {s: samples(r) for s, r in test.items()}
    return _fit_and_test(x_tr, y_tr, tests, models, feature_columns(input_config))


def fit_all(
    recordings: dict[str, Recording],
    model: str,
    augment: Seat13Augment | None,
    input_config: str = "C",
):
    """Train one model on every given person (and their synthetic copies)."""
    x, y = fold_training_set(recordings, list(recordings), augment)
    return make_model(model).fit(x[:, feature_columns(input_config)], y), len(y)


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
