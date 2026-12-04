"""Body-weight variants of a measured-seconds CSV (posture-server/contracts/measured-seconds.md).

Works on raw ADC values, before any feature is computed, so the output goes through the same
posture-server ``import-raw`` step as a measured file. Features are not computed here.

Sensor model (seat-firmware README): 3V3 - FSR - node - 10 kOhm - GND, 12-bit ADC::

    V / Vcc = g / (1 + g)        g = R_pulldown / R_fsr, roughly proportional to force
    ADC     = 4095 * (V / Vcc) / rho, clipped at 4095      rho = ADC full scale / Vcc

A reading becomes a load ``g``, the load is multiplied, and the result becomes a reading again.
Per synthetic participant the multiplier is::

    (weight / ref_weight) ** beta     beta ~ U(beta_range); < 1 because contact area grows too
    * lognormal(contact_sigma)        overall contact level (cushion, seating, sensor contact)
    * smooth 4x4 field, per-sensor gain, a centre-to-edge "spread" that grows with weight

plus a small re-seating gain per trial and a small noise per second.

Two things the data cannot tell are assumptions:

* 4095 is clipped. The hidden load is drawn once per (participant, channel) between the clip
  level and ``sat_headroom`` times it.
* 0 means "no contact or no force" and stays 0. Extra 0 bursts are added at ``dropout_rate``
  so a model does not learn one session's broken contacts as a posture cue.

Nothing here is calibrated against a second person. The output is training-set variety, not a
measurement: never evaluate on it (``is_synthetic`` lets the experiment runner refuse).
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import random
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

ADC_MAX = 4095
SAT_LEVEL = 4090  # readings at or above this count as clipped
CHANNELS = 16
GRID = 4  # channel k sits at (k // 4, k % 4); the orientation does not matter here
META_COLUMNS = ["participant_id", "session_id", "trial_id", "posture", "second", "sample_count"]
SYNTHETIC_PREFIX = "AUG-"


def is_synthetic(subject_id: str) -> bool:
    return subject_id.startswith(SYNTHETIC_PREFIX)


@dataclass(frozen=True)
class AugmentParams:
    ref_weight: float = 70.0  # weight of the measured person, kg
    weights: tuple[float, ...] = (45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110)
    per_weight: int = 3
    seed: int = 0
    rho: float = 0.95  # ESP32 at 11 dB attenuation: about 0.94-0.97
    beta_range: tuple[float, float] = (0.5, 1.0)
    contact_sigma: float = 0.35
    shape_sigma: float = 0.15
    sensor_sigma: float = 0.05
    spread_per_lnw: float = 0.3
    spread_sigma: float = 0.1
    reseat_sigma: float = 0.05
    noise_sigma: float = 0.01
    sat_headroom: float = 2.5
    dropout_rate: float = 0.03


def to_load(adc: float, rho: float) -> float:
    a = min(adc / ADC_MAX, 1.0) * rho
    return a / (1.0 - a)


def to_adc(load: float, rho: float) -> float:
    a = load / (1.0 + load) / rho
    return min(float(ADC_MAX), max(0.0, round(a * ADC_MAX * 2) / 2))  # medians come in 0.5 steps


def to_load_array(adc: np.ndarray, rho: float) -> np.ndarray:
    """``to_load`` on an array (same values, element by element)."""
    a = np.minimum(np.asarray(adc, dtype=float) / ADC_MAX, 1.0) * rho
    return a / (1.0 - a)


def to_adc_array(load: np.ndarray, rho: float) -> np.ndarray:
    """``to_adc`` on an array (same values, element by element)."""
    a = np.asarray(load, dtype=float) / (1.0 + load) / rho
    return np.clip(np.round(a * ADC_MAX * 2) / 2, 0.0, float(ADC_MAX))


def _bilinear_field(rng: random.Random, sigma: float) -> list[float]:
    """Smooth log-gain over the 4x4 grid: bilinear blend of four random corner values."""
    c = [rng.gauss(0, sigma) for _ in range(4)]
    out = []
    for k in range(CHANNELS):
        r, col = (k // GRID) / (GRID - 1), (k % GRID) / (GRID - 1)
        out.append(
            c[0] * (1 - r) * (1 - col)
            + c[1] * (1 - r) * col
            + c[2] * r * (1 - col)
            + c[3] * r * col
        )
    return out


def _spread_field(kappa: float) -> list[float]:
    """Log-gain that grows with distance from the grid centre, zero on average."""
    mid = (GRID - 1) / 2
    d2 = [((k // GRID - mid) ** 2 + (k % GRID - mid) ** 2) / (2 * mid**2) for k in range(CHANNELS)]
    mean = sum(d2) / CHANNELS
    return [kappa * (v - mean) for v in d2]


def make_subject(rng: random.Random, weight: float, p: AugmentParams) -> dict:
    ln_w = math.log(weight / p.ref_weight)
    beta = rng.uniform(*p.beta_range)
    contact = rng.gauss(0, p.contact_sigma)
    kappa = p.spread_per_lnw * ln_w + rng.gauss(0, p.spread_sigma)
    shape = _bilinear_field(rng, p.shape_sigma)
    spread = _spread_field(kappa)
    sensor = [rng.gauss(0, p.sensor_sigma) for _ in range(CHANNELS)]
    return {
        "weight_kg": weight,
        "beta": beta,
        "contact_log_gain": contact,
        "spread_kappa": kappa,
        "log_gain": [
            beta * ln_w + contact + shape[k] + spread[k] + sensor[k] for k in range(CHANNELS)
        ],
        # where between the clip level and clip level * headroom a clipped channel really is
        "sat_quantile": [rng.random() for _ in range(CHANNELS)],
    }


def augment_trial(
    rng: random.Random, rows: list[list[float]], subject: dict, p: AugmentParams
) -> list[list[float]]:
    """``rows``: the trial's seconds in order, 16 ADC values each."""
    u_sat = to_load(ADC_MAX, p.rho)
    reseat = rng.gauss(0, p.reseat_sigma)
    trial_field = _bilinear_field(rng, p.reseat_sigma)
    dropped: dict[int, range] = {}
    for k in range(CHANNELS):
        if rng.random() < p.dropout_rate:
            start = rng.randrange(len(rows))
            dropped[k] = range(start, start + rng.randint(1, len(rows)))
    out = []
    for i, row in enumerate(rows):
        values = []
        for k, v in enumerate(row):
            if v <= 0 or (k in dropped and i in dropped[k]):
                values.append(0.0)
                continue
            if v >= SAT_LEVEL:
                load = u_sat * p.sat_headroom ** subject["sat_quantile"][k]
            else:
                load = to_load(v, p.rho)
            gain = subject["log_gain"][k] + reseat + trial_field[k] + rng.gauss(0, p.noise_sigma)
            values.append(to_adc(load * math.exp(gain), p.rho))
        out.append(values)
    return out


def augment_file(
    measured: Path, out_dir: Path, params: AugmentParams, source_participant: str | None = None
) -> tuple[Path, int, int]:
    """Write ``augmented.csv`` and ``augment_meta.json`` under ``out_dir``.

    Returns (csv path, synthetic participants, rows). Measured rows are not copied.
    """
    with measured.open(encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    participants = sorted({r["participant_id"] for r in rows})
    source = source_participant or (participants[0] if len(participants) == 1 else None)
    if source not in participants:
        raise ValueError(f"choose the participant to augment from {participants}")
    if is_synthetic(source):
        raise ValueError(f"{source} is already synthetic; augment a measured participant")
    trials: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        if r["participant_id"] == source:
            trials[r["trial_id"]].append(r)
    for trs in trials.values():
        trs.sort(key=lambda r: int(r["second"]))

    rng = random.Random(params.seed)
    subjects = {}
    out_rows = []
    for w in params.weights:
        for n in range(1, params.per_weight + 1):
            pid = f"{SYNTHETIC_PREFIX}W{round(w):03d}-{n:02d}"
            subject = make_subject(rng, w, params)
            subjects[pid] = {
                k: v for k, v in subject.items() if k not in ("log_gain", "sat_quantile")
            }
            for tid, trs in trials.items():
                values = [[float(r[f"C{k}"]) for k in range(CHANNELS)] for r in trs]
                for r, new in zip(trs, augment_trial(rng, values, subject, params), strict=True):
                    out_rows.append(
                        [
                            pid,
                            r["session_id"],
                            f"{tid[:8]}-{pid}",
                            r["posture"],
                            r["second"],
                            r["sample_count"],
                            *new,
                        ]
                    )
    out_dir.mkdir(parents=True, exist_ok=True)
    out_csv = out_dir / "augmented.csv"
    with out_csv.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(META_COLUMNS + [f"C{k}" for k in range(CHANNELS)])
        writer.writerows(out_rows)
    meta = {
        "synthetic": True,
        "source_file_sha256": hashlib.sha256(measured.read_bytes()).hexdigest(),
        "source_participant": source,
        "params": asdict(params),
        "subjects": subjects,
    }
    (out_dir / "augment_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return out_csv, len(subjects), len(out_rows)
