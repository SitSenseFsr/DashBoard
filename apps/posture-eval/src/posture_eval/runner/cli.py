"""``posture-eval`` command line: ``run`` a protocol, ``export`` a model artifact, ``augment``
a measured-seconds CSV into body-weight variants."""

from __future__ import annotations

import argparse
from pathlib import Path

import yaml

from posture_eval.augment.weight import AugmentParams, augment_file
from posture_eval.data.dataset import load_dataset
from posture_eval.models.zoo import MODELS
from posture_eval.runner.artifact import export_artifact
from posture_eval.runner.experiment import run_experiment, summary_rows, write_run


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
    return parser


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
