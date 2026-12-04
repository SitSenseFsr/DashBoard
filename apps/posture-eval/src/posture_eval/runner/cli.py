"""``posture-eval`` command line: ``run`` a protocol, ``export`` a model artifact, ``augment``
a measured-seconds CSV into body-weight variants, ``seat13`` a leave-one-subject-out test on
13-sensor ws-live recordings with training-set augmentation, ``seat13-report`` the dashboard's
summary JSON of those results, ``seat13-cnn`` a heatmap CNN trained on some subjects and tested
on others (optionally exported for posture-server)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import yaml

from posture_eval.augment.weight import AugmentParams, augment_file
from posture_eval.data.dataset import load_dataset
from posture_eval.models.zoo import MODELS
from posture_eval.runner.artifact import export_artifact
from posture_eval.runner.experiment import run_experiment, summary_rows, write_run
from posture_eval.seat13 import (
    CLASS_ORDER,
    V2_RECIPE,
    Seat13Augment,
    fit_all,
    holdout,
    loso,
    mean_by_model,
    read_recording,
    save_model,
)
from posture_eval.seat13_report import build_report, transfer_accuracy


def add_augment_args(p: argparse.ArgumentParser) -> None:
    """Training-set augmentation flags shared by ``seat13`` and ``seat13-cnn``."""
    a = Seat13Augment()
    p.add_argument("--no-augment", action="store_true", help="train on real data only")
    p.add_argument("--no-mirror", action="store_true")
    p.add_argument("--no-load", action="store_true")
    p.add_argument("--copies", type=int, default=a.copies)
    p.add_argument("--seed", type=int, default=a.seed)
    p.add_argument("--weight-sigma", type=float, default=a.weight_sigma)
    p.add_argument("--sensor-sigma", type=float, default=a.sensor_sigma)
    p.add_argument("--dead-prob", type=float, default=a.dead_prob)
    v2 = p.add_argument_group("augmentation v2 (any of these switches to the v2 engine)")
    v2.add_argument("--augment-recipe", choices=["v1", "v2"], default="v1",
                    help="v2: the options chosen on 8-person LOSO (README 2026-12-04); the "
                    "flags below are added on top")
    v2.add_argument("--flaky", type=float, default=0.0, metavar="P",
                    help="chance per copy of a channel lost during part of the recording")
    v2.add_argument("--ref-jitter", action="store_true",
                    help="copy's reference from a random 3 s of its upright")
    v2.add_argument("--intensity", type=float, default=0.0, metavar="W",
                    help="posture change from upright x U(1-W, 1+W)")
    v2.add_argument("--mixup", type=float, default=0.0, metavar="P",
                    help="chance per copy of blending with another training person")
    v2.add_argument("--gradient", type=float, default=0.0, metavar="SIGMA",
                    help="front-back log-gain per seat row ~ N(0, SIGMA)")
    v2.add_argument("--overlap", action="store_true", help="training windows every 0.25 s")


def augment_from_args(args: argparse.Namespace) -> Seat13Augment | None:
    if args.no_augment:
        return None
    opts = dict(V2_RECIPE) if args.augment_recipe == "v2" else {}
    flags = {"flaky_prob": args.flaky, "intensity": args.intensity, "mixup_prob": args.mixup,
             "gradient_sigma": args.gradient}
    opts.update({k: v for k, v in flags.items() if v > 0})
    opts.update({k: True for k in ("ref_jitter", "overlap") if getattr(args, k)})
    return Seat13Augment(
        copies=args.copies, mirror=not args.no_mirror, load=not args.no_load, seed=args.seed,
        weight_sigma=args.weight_sigma, sensor_sigma=args.sensor_sigma,
        dead_prob=args.dead_prob, **opts,
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="posture-eval", description="SitSense posture experiments"
    )
    sub = parser.add_subparsers(dest="command", required=True)

    run = sub.add_parser("run", help="run a protocol (input configs x models, subject-wise split)")
    run.add_argument("protocol", type=Path, help="e.g. protocols/model-comparison.yaml")
    run.add_argument("--manifest", type=Path, default=Path("datasets/manifest.yaml"))
    run.add_argument("--runs-dir", type=Path, default=Path("runs"))

    export = sub.add_parser("export", help="train one model on the dataset and save the artifact")
    export.add_argument("--input-config", required=True, choices=["A", "B", "C"])
    export.add_argument("--model", required=True, help="a model name, or 'all' for every model")
    export.add_argument(
        "--out",
        type=Path,
        required=True,
        help="new directory for the artifact; with --model all, the folder that gets one "
        "<model>-<config> subfolder per model (what posture-server --models-dir reads)",
    )
    export.add_argument("--manifest", type=Path, default=Path("datasets/manifest.yaml"))
    export.add_argument(
        "--exclude-subject", action="append", default=[], help="keep a subject out of training"
    )

    d = AugmentParams()
    augment = sub.add_parser(
        "augment",
        help="make body-weight variants of a measured-seconds CSV (training-set variety only)",
    )
    augment.add_argument("measured", type=Path, help="measured-seconds CSV (raw ADC, 1 row = 1 s)")
    augment.add_argument("out_dir", type=Path, help="folder outside git, e.g. datasets/raw/aug")
    augment.add_argument(
        "--source-participant", help="participant to augment (default: the only one)"
    )
    augment.add_argument(
        "--ref-weight", type=float, default=d.ref_weight, help="measured person, kg"
    )
    augment.add_argument(
        "--weights", default=",".join(str(round(w)) for w in d.weights), help="target weights, kg"
    )
    augment.add_argument("--per-weight", type=int, default=d.per_weight)
    augment.add_argument("--seed", type=int, default=d.seed)
    augment.add_argument("--contact-sigma", type=float, default=d.contact_sigma)
    augment.add_argument("--dropout-rate", type=float, default=d.dropout_rate)

    seat13 = sub.add_parser(
        "seat13",
        help="leave-one-subject-out (or --test holdout) on 13-sensor ws-live recordings, "
        "training-set augmentation",
    )
    seat13.add_argument(
        "--rec", action="append", required=True, metavar="ID=PATH",
        help="one subject's recording (JSONL with _label); use an anonymous ID",
    )
    seat13.add_argument("--models", default="random_forest", help="comma-separated, or 'all'")
    seat13.add_argument("--input-config", default="C", choices=["A", "B", "C"])
    add_augment_args(seat13)
    seat13.add_argument("--test", help="comma-separated IDs: train on the others, test these "
                        "(holdout) instead of leave-one-subject-out")
    seat13.add_argument("--jobs", type=int, default=1, help="LOSO folds in parallel")
    seat13.add_argument("--out", type=Path, help="write the per-fold results as JSON")
    seat13.add_argument(
        "--save", type=Path,
        help="then train the first model on everyone (with --test: the training people) and "
        "save it (joblib) for live use",
    )

    export13 = sub.add_parser(
        "seat13-export",
        help="turn a seat13 --save model into a posture-server model folder (--models-dir)",
    )
    export13.add_argument("model", type=Path, help="seat13 --save joblib")
    export13.add_argument("--out", type=Path, required=True, help="new folder; its name is the id")
    export13.add_argument("--loso", type=Path, help="seat13 --out JSON for meta.json evaluation")
    export13.add_argument("--subjects", help="comma-separated anonymous IDs it was trained on")
    export13.add_argument("--layout", type=Path, help="sensor layout (default: seat13 seed)")

    cnn = sub.add_parser(
        "seat13-cnn",
        help="heatmap CNN on 13-sensor recordings: train on some subjects, test on --test "
        "(needs the cnn group: uv run --group cnn)",
    )
    cnn.add_argument("--rec", action="append", required=True, metavar="ID=PATH",
                     help="one subject's recording (JSONL with _label); use an anonymous ID")
    cnn.add_argument("--test", required=True, help="comma-separated IDs kept out of training")
    cnn.add_argument("--input-config", default="A", choices=["A", "B", "C"],
                     help="A: values only (no Baseline), C: values and change from upright")
    cnn.add_argument("--epochs", type=int, default=30)
    cnn.add_argument("--device", default="cpu", choices=["cpu", "mps", "auto"],
                     help="PyTorch device; auto = Apple GPU (mps) when available. CPU and GPU "
                     "results differ slightly: compare settings on the same device")
    add_augment_args(cnn)
    cnn.add_argument("--out", type=Path, help="write the test results as JSON")
    cnn.add_argument("--export", type=Path, help="posture-server model folder to create")

    std = sub.add_parser(
        "seat13-standard-baseline",
        help="standard upright of the training people (posture-server judges a sitter without "
        "a Baseline against it); optionally score every model folder with it",
    )
    std.add_argument("--rec", action="append", required=True, metavar="ID=PATH",
                     help="a training subject's recording (JSONL with _label); anonymous ID")
    std.add_argument("--out", type=Path, required=True,
                     help="standard-baseline.json to write (put it in the server's models folder)")
    std.add_argument("--models-dir", type=Path,
                     help="fill meta.json evaluation_without_baseline of the folders here")
    std.add_argument("--test", action="append", default=[], metavar="ID=PATH",
                     help="held-out subject's recording for --models-dir")
    std.add_argument("--layout", type=Path, help="sensor layout (default: seat13 seed)")

    report = sub.add_parser(
        "seat13-report",
        help="one JSON of seat13 results for the dashboard (anonymous IDs and aggregates only)",
    )
    report.add_argument("--noaug", type=Path, required=True, help="seat13 --no-augment --out JSON")
    report.add_argument(
        "--aug", type=Path, nargs="+", required=True,
        help="seat13 --out JSONs, one per augment seed; the first gives the per-posture, "
        "per-person and confusion detail",
    )
    report.add_argument(
        "--transfer-model", type=Path, required=True,
        help="seat13 --save model trained on fewer people, tested on the --rec people it never saw",
    )
    report.add_argument(
        "--trained-on", required=True, help="comma-separated IDs the transfer model was trained on"
    )
    report.add_argument(
        "--rec", action="append", required=True, metavar="ID=PATH",
        help="recordings as for seat13; the IDs outside --trained-on are tested",
    )
    report.add_argument("--date", required=True, help="recording date, e.g. 2026-11-24")
    report.add_argument("--out", type=Path, required=True)
    return parser


def parse_recs(items: list[str]) -> dict[str, Path]:
    out: dict[str, Path] = {}
    for item in items:
        sid, sep, path = item.partition("=")
        if not sep or not sid or not path:
            raise ValueError(f"--rec needs ID=PATH, got {item!r}")
        if sid in out:
            raise ValueError(f"subject {sid!r} given twice")
        out[sid] = Path(path)
    return out


def run_seat13_report(args: argparse.Namespace) -> None:
    import joblib

    trained_on = args.trained_on.split(",")
    tested = {s: p for s, p in parse_recs(args.rec).items() if s not in trained_on}
    if not tested:
        raise ValueError("no --rec outside --trained-on to test the transfer model on")
    transfer = transfer_accuracy(
        joblib.load(args.transfer_model), {s: read_recording(p) for s, p in tested.items()}
    )
    runs = [json.loads(p.read_text(encoding="utf-8")) for p in [args.noaug, *args.aug]]
    report = build_report(runs[0], runs[1:], transfer, trained_on, args.date)
    for s in report["settings"]:
        acc = " / ".join(f"{a:.3f}" for a in s["accuracy"])
        print(f"{s['model']:<22}{'augment' if s['augment'] else 'no augment':<12}{acc}")
    t = report["transfer"]
    print(f"transfer on {','.join(t['testedOn'])}: "
          f"{t['fewerPeople']:.3f} -> {t['allPeople']:.3f}")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"saved: {args.out}")


def run_seat13(args: argparse.Namespace) -> None:
    recordings = {s: read_recording(p) for s, p in parse_recs(args.rec).items()}
    if len(recordings) < 2:
        raise ValueError("seat13 needs at least 2 subjects")
    models = list(MODELS) if args.models == "all" else args.models.split(",")
    augment = augment_from_args(args)
    test = args.test.split(",") if args.test else []
    unknown = [s for s in test if s not in recordings]
    if unknown:
        raise ValueError(f"--test IDs {unknown} have no --rec")
    train = {s: r for s, r in recordings.items() if s not in test}
    if test:
        rows = holdout(train, {s: recordings[s] for s in test}, models, augment,
                       args.input_config)
    else:
        rows = loso(recordings, models, augment, args.input_config, n_jobs=args.jobs)
    print(f"{'held_out':<10}{'model':<22}{'n_train':>8}{'accuracy':>10}{'macro_f1':>10}  recall")
    for r in rows:
        recall = " ".join(f"{c} {v:.2f}" for c, v in r["recall"].items())
        print(
            f"{r['held_out']:<10}{r['model']:<22}{r['n_train']:>8}"
            f"{r['accuracy']:>10.3f}{r['macro_f1']:>10.3f}  {recall}"
        )
    for model, m in mean_by_model(rows).items():
        print(f"mean      {model:<22}{'':>8}{m['accuracy']:>10.3f}{m['macro_f1']:>10.3f}")
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "classes": CLASS_ORDER, "input_config": args.input_config,
            "split": "holdout" if test else "leave-one-subject-out", "train": sorted(train),
            "augment": None if augment is None else augment.__dict__, "folds": rows,
        }
        args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"\nsaved: {args.out}")
    if args.save:
        estimator, n_train = fit_all(train, models[0], augment, args.input_config)
        save_model(estimator, args.save, model=models[0], input_config=args.input_config,
                   n_subjects=len(train), n_train=n_train, augment=augment)
        print(f"model trained on {len(train)} subjects ({n_train} samples): {args.save}")


def run_seat13_standard(args: argparse.Namespace) -> None:
    from posture_eval.seat13_export import DEFAULT_LAYOUT
    from posture_eval.seat13_standard import evaluate_models, write_standard

    if args.models_dir is not None and not args.test:
        raise ValueError("--models-dir needs --test recordings")
    train = {s: read_recording(p) for s, p in parse_recs(args.rec).items()}
    tests = {s: read_recording(p) for s, p in parse_recs(args.test).items()}
    overlap = sorted(set(train) & set(tests))
    if overlap:
        raise ValueError(f"{overlap} are in both --rec and --test")
    layout = json.loads((args.layout or DEFAULT_LAYOUT).read_text(encoding="utf-8"))
    ref = write_standard(train, layout, args.out)
    print(f"saved: {args.out} ({len(train)} people)")
    if args.models_dir is not None:
        for name, acc in evaluate_models(args.models_dir, tests, ref, layout).items():
            print(f"{name:12} without a Baseline: {acc:.3f}")


def run_seat13_cnn(args: argparse.Namespace) -> None:
    import numpy as np

    from posture_eval import seat13_cnn as cnn
    from posture_eval.seat13 import fold_training_set, samples, score

    paths = parse_recs(args.rec)
    test = args.test.split(",")
    unknown = [s for s in test if s not in paths]
    if unknown:
        raise ValueError(f"--test IDs {unknown} have no --rec")
    train_ids = [s for s in paths if s not in test]
    recordings = {s: read_recording(p) for s, p in paths.items()}
    augment = augment_from_args(args)
    layout = cnn.default_layout()
    op = cnn.heatmap_operator(layout)
    x_tr, labels = fold_training_set(recordings, train_ids, augment)
    images = cnn.to_images(x_tr, op, args.input_config)
    device = cnn.resolve_device(args.device)
    params, classes = cnn.train(images, labels, epochs=args.epochs, seed=args.seed,
                                device=device)
    folds = []
    for s in test:
        x, y = samples(recordings[s])
        pred = cnn.predict(params, classes, cnn.to_images(x, op, args.input_config))
        folds.append(score(s, "cnn", len(labels), y, pred))
        print(f"{s:<8} accuracy {folds[-1]['accuracy']:.3f}  macro_f1 {folds[-1]['macro_f1']:.3f}")
    run = {"classes": CLASS_ORDER, "input_config": args.input_config, "split": "holdout",
           "train": train_ids, "epochs": args.epochs, "device": device,
           "augment": None if augment is None else augment.__dict__, "folds": folds}
    print(f"mean     accuracy {np.mean([f['accuracy'] for f in folds]):.3f}")
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(run, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"saved: {args.out}")
    if args.export:
        from posture_eval.seat13_export import loso_evaluation

        evaluation = {**loso_evaluation(run, "cnn"), "method": "holdout"}
        out = cnn.export(params, classes, op, args.export, input_config=args.input_config,
                         layout=layout, subjects=train_ids, n_train=len(labels),
                         evaluation=evaluation)
        print(f"exported: {out}")


def run_augment(args: argparse.Namespace) -> None:
    params = AugmentParams(
        ref_weight=args.ref_weight,
        weights=tuple(float(w) for w in args.weights.split(",")),
        per_weight=args.per_weight,
        seed=args.seed,
        contact_sigma=args.contact_sigma,
        dropout_rate=args.dropout_rate,
    )
    out, subjects, rows = augment_file(args.measured, args.out_dir, params, args.source_participant)
    print(f"{subjects} synthetic participants, {rows} rows -> {out}")


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    try:
        if args.command == "augment":
            run_augment(args)
            return
        if args.command == "seat13":
            run_seat13(args)
            return
        if args.command == "seat13-export":
            from posture_eval.seat13_export import DEFAULT_LAYOUT, export_seat13

            out = export_seat13(
                args.model, args.out, layout_path=args.layout or DEFAULT_LAYOUT,
                loso_run=args.loso, subjects=args.subjects.split(",") if args.subjects else None,
            )
            print(f"saved: {out}")
            return
        if args.command == "seat13-report":
            run_seat13_report(args)
            return
        if args.command == "seat13-cnn":
            run_seat13_cnn(args)
            return
        if args.command == "seat13-standard-baseline":
            run_seat13_standard(args)
            return
        dataset = load_dataset(args.manifest)
        if args.command == "run":
            protocol = yaml.safe_load(args.protocol.read_text(encoding="utf-8"))
            results = run_experiment(dataset, protocol)
            out = write_run(results, protocol, args.runs_dir)
            print(f"{'config':<7}{'model':<22}{'features':>9}{'macro_f1':>10}{'accuracy':>10}")
            for r in summary_rows(results):
                print(
                    f"{r['input_config']:<7}{r['model']:<22}{r['n_features']:>9}"
                    f"{r['macro_f1']:>10}{r['accuracy']:>10}"
                )
            print(f"\nsaved: {out}")
        else:
            excluded = tuple(args.exclude_subject)
            if args.model == "all":
                targets = [(m, args.out / f"{m}-{args.input_config}") for m in MODELS]
            else:
                targets = [(args.model, args.out)]
            for model_name, out_dir in targets:
                out = export_artifact(dataset, args.input_config, model_name, out_dir, excluded)
                print(f"saved: {out}")
    except (ValueError, FileExistsError, OSError) as exc:
        raise SystemExit(f"error: {exc}") from exc


if __name__ == "__main__":
    main()
