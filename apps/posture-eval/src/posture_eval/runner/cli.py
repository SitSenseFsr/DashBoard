"""``posture-eval`` command line: ``run`` a protocol, ``export`` a model artifact."""

from __future__ import annotations

import argparse
from pathlib import Path

import yaml

from posture_eval.data.dataset import load_dataset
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
    export.add_argument("--model", required=True)
    export.add_argument("--out", type=Path, required=True, help="new directory for the artifact")
    export.add_argument("--manifest", type=Path, default=Path("datasets/manifest.yaml"))
    export.add_argument(
        "--exclude-subject", action="append", default=[], help="keep a subject out of training"
    )
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    try:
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
            out = export_artifact(
                dataset, args.input_config, args.model, args.out, tuple(args.exclude_subject)
            )
            print(f"saved: {out}")
    except (ValueError, FileExistsError, OSError) as exc:
        raise SystemExit(f"error: {exc}") from exc


if __name__ == "__main__":
    main()
