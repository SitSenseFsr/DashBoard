"""Augmentation v2 experiment for the 13-sensor seat (README "2026-12-04 결과: 증강 v2").

Runs (augmentation config x seed x split) units in parallel and appends one JSON line per test
person and model to ``--out`` (resumable: units already in the file are skipped).

    uv run --group cnn python scripts/seat13_aug2_experiment.py --recs runs/recs.json \
        --split loso-dev --configs v1,v1v,flaky --seeds 0,1,2 --models sklearn \
        --out runs/aug2/selection.jsonl

``--recs`` is a JSON file {anonymous ID: recording path}; keep it under ``runs/`` (git-ignored).
Splits: ``loso-dev`` (the 8 development people, one out at a time), ``holdout`` (8 -> U16, U17),
``loso-all`` (all 10, one out at a time). Every test is a real recording; synthetic copies and
mixup partners come only from the unit's training people (``seat13.fold_training_set``).
"""

from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

import numpy as np

from posture_eval.seat13 import (
    Seat13Augment,
    feature_columns,
    fold_training_set,
    read_recording,
    samples,
    score,
    training_samples,
)

DEV = ["U03", "U04", "U05", "U11", "U12", "U13", "U14", "U15"]
TEST = ["U16", "U17"]
SKLEARN = ["random_forest", "svm", "decision_tree"]
GROUPS = {"sklearn": SKLEARN, "trees": ["random_forest", "decision_tree"], "cnn": ["cnn"]}

# name -> Seat13Augment options (None = no augmentation). Candidates sit on top of v1.
CONFIGS: dict[str, dict | None] = {
    "noaug": None,
    "v1": {},
    "v1v": {"vectorized": True},  # v1 on the v2 engine: the paired reference for candidates
    "flaky": {"flaky_prob": 0.3},
    "ref_jitter": {"ref_jitter": True},
    "intensity": {"intensity": 0.3},
    "mixup": {"mixup_prob": 0.5},
    "gradient": {"gradient_sigma": 0.15},
    "overlap": {"overlap": True},
    # v1 strength sweep (v1 path)
    "copies10": {"copies": 10},
    "copies40": {"copies": 40},
    "weight015": {"weight_sigma": 0.15},
    "weight035": {"weight_sigma": 0.35},
    "sensor01": {"sensor_sigma": 0.1},
    "sensor03": {"sensor_sigma": 0.3},
    "dead0": {"dead_prob": 0.0},
    "dead03": {"dead_prob": 0.3},
}


def parse_config(name: str) -> dict | None:
    """A CONFIGS name, or options joined by '+' (e.g. 'flaky+mixup') on the v2 engine."""
    if name in CONFIGS:
        return CONFIGS[name]
    out: dict = {"vectorized": True}
    for part in name.split("+"):
        out.update(CONFIGS[part] or {})
    return out


def splits(kind: str, ids: list[str]) -> list[tuple[list[str], list[str]]]:
    if kind == "holdout":
        return [(DEV, TEST)]
    people = DEV if kind == "loso-dev" else ids
    return [([s for s in people if s != h], [h]) for h in people]


def _v1_cached(base: Path, config: str, seed: int, subject: str, rec, augment):
    path = base / "aug2" / "cache" / f"{config}-{seed}-{subject}.npz"
    if path.exists():
        with np.load(path) as z:
            return z["x"], [str(c) for c in z["y"]]
    x, y = training_samples(rec, augment, subject)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.tmp.npz")
    np.savez(tmp, x=x, y=np.asarray(y))
    os.replace(tmp, path)
    return x, y


def _progress_file(base: Path, label: str):
    """Epoch callback for the live viewer: overwrites runs/aug2/progress/<pid>.json.
    Training loss only; the held-out people are never scored per epoch."""
    path = base / "aug2" / "progress" / f"{os.getpid()}.json"
    path.parent.mkdir(parents=True, exist_ok=True)

    def write(epoch: int, epochs: int, loss: float) -> None:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"epoch": epoch, "epochs": epochs, "loss": round(loss, 4),
                                   "label": label}), encoding="utf-8")
        os.replace(tmp, path)

    return write


def run_unit(recs_json: str, config: str, seed: int, train: list[str], test: list[str],
             group: str, epochs: int, svm_max: int = 0, device: str = "cpu") -> list[dict]:
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    paths = json.loads(Path(recs_json).read_text(encoding="utf-8"))
    recs = {s: read_recording(Path(paths[s])) for s in train + test}
    opts = parse_config(config)
    augment = None if opts is None else Seat13Augment(seed=seed, **opts)
    if augment is not None and not augment.v2:
        # v1 copies do not depend on the fold: cache each person's (slow) v1 samples
        parts = [_v1_cached(Path(recs_json).parent, config, seed, s, recs[s], augment)
                 for s in train]
        x_tr, y_tr = np.vstack([x for x, _ in parts]), [c for _, ys in parts for c in ys]
    else:
        x_tr, y_tr = fold_training_set({s: recs[s] for s in train}, train, augment)
    tests = {s: samples(recs[s]) for s in test}  # real recordings, first 3 s reference
    rows = []
    for cfg in "AC":
        cols = feature_columns(cfg)
        if group != "cnn":
            from posture_eval.models.zoo import make_model

            for name in GROUPS[group]:
                t = time.time()
                xs, ys = x_tr, np.asarray(y_tr)
                if name == "svm" and 0 < svm_max < len(ys):  # selection only: fewer rows
                    keep = np.sort(np.random.default_rng(seed).choice(len(ys), svm_max, False))
                    xs, ys = xs[keep], ys[keep]
                est = make_model(name).fit(xs[:, cols], ys)
                for s, (x, y) in tests.items():
                    rows.append({**score(s, name, len(ys), y, est.predict(x[:, cols])),
                                 "input_config": cfg, "fit_s": round(time.time() - t, 1)})
        else:
            import torch

            from posture_eval import seat13_cnn as cnn

            torch.set_num_threads(1)
            op = cnn.heatmap_operator(cnn.default_layout())
            t = time.time()
            who = test[0] if len(test) == 1 else "hold"
            label = f"{config[:22 - len(f' s{seed} {who} {cfg}')]} s{seed} {who} {cfg}"
            params, classes = cnn.train(cnn.to_images(x_tr, op, cfg), y_tr, epochs=epochs,
                                        seed=seed, device=device,
                                        progress=_progress_file(Path(recs_json).parent, label))
            for s, (x, y) in tests.items():
                pred = cnn.predict(params, classes, cnn.to_images(x, op, cfg))
                rows.append({**score(s, "cnn", len(y_tr), y, pred), "input_config": cfg,
                             "epochs": epochs, "device": device,
                             "fit_s": round(time.time() - t, 1)})
    for r in rows:
        r.update({"config": config, "seed": seed, "train": train})
    return rows


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--recs", required=True, help="JSON {anonymous ID: recording path}")
    ap.add_argument("--split", required=True, choices=["loso-dev", "holdout", "loso-all"])
    ap.add_argument("--configs", required=True, help="comma-separated CONFIGS names")
    ap.add_argument("--seeds", default="0,1,2")
    ap.add_argument("--models", default="sklearn", choices=list(GROUPS))
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--jobs", type=int, default=10)
    ap.add_argument("--svm-max", type=int, default=0,
                    help="selection only: fit the SVM on at most this many training rows")
    ap.add_argument("--device", default="cpu", help="CNN device: cpu, mps or auto")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    from joblib import Parallel, delayed

    ids = list(json.loads(Path(args.recs).read_text(encoding="utf-8")))
    done = set()
    if args.out.exists():
        for line in args.out.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            if r["model"] in GROUPS[args.models]:
                done.add((r["config"], r["seed"], tuple(r["train"])))
    units = []
    for config in args.configs.split(","):
        seeds = [0] if CONFIGS.get(config, 1) is None and args.models != "cnn" else \
            [int(s) for s in args.seeds.split(",")]
        for seed in seeds:
            for train, test in splits(args.split, ids):
                if (config, seed, tuple(train)) not in done:
                    units.append((config, seed, train, test))
    units.sort(key=lambda u: u[1])  # seed 0 of every config first
    print(f"{len(units)} units", flush=True)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    jobs = Parallel(n_jobs=args.jobs, return_as="generator_unordered")(
        delayed(run_unit)(args.recs, c, s, tr, te, args.models, args.epochs, args.svm_max,
                          args.device)
        for c, s, tr, te in units
    )
    for n, rows in enumerate(jobs, 1):
        with args.out.open("a", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r) + "\n")
        r = rows[0]
        print(f"[{n}/{len(units)}] {r['config']} seed {r['seed']} -> {r['held_out']} "
              f"acc {np.mean([x['accuracy'] for x in rows]):.3f}", flush=True)


if __name__ == "__main__":
    main()
