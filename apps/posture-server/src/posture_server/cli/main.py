"""``posture-server`` command line."""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

from posture_server import __version__
from posture_server.sensors.layout import DEFAULT_LAYOUT_PATH, load_layout

APP_DIR = Path(__file__).resolve().parents[3]
DEFAULT_DB_PATH = APP_DIR / "data" / "sitsense.db"
DEFAULT_OPENAPI_PATH = APP_DIR / "contracts" / "openapi.json"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="posture-server", description="SitSense posture server")
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="command", required=True)

    serve = sub.add_parser(
        "serve", help="relay seat frames and 1-second aggregates over WS /ws/live"
    )
    serve.add_argument("--host", default="127.0.0.1", help="bind address (default: 127.0.0.1)")
    serve.add_argument("--port-http", type=int, default=8000, help="HTTP port (default: 8000)")
    serve.add_argument(
        "--source",
        choices=["serial", "mock", "replay"],
        default="serial",
        help="frame source: ESP32 over USB serial, synthetic frames, or a measured-seconds CSV "
        "played back (default: serial)",
    )
    serve.add_argument("--replay-file", type=Path, help="measured-seconds CSV for --source replay")
    serve.add_argument(
        "--replay-participant",
        action="append",
        metavar="ID",
        help="participant to play; repeat to play several in this order (default: all)",
    )
    serve.add_argument(
        "--replay-hold", type=int, default=2, help="times each trial is played in a row"
    )
    serve.add_argument(
        "--models-dir",
        type=Path,
        help="folder of model artifacts (posture-eval export); each subfolder becomes a "
        "classifier the dashboard can switch to. Only use folders you made: loading runs code",
    )
    serve.add_argument(
        "--model", help="classifier to start with: a subfolder of --models-dir (default: rules)"
    )
    serve.add_argument(
        "--serial-port",
        help="serial device, e.g. /dev/cu.usbserial-0001 or COM5. "
        "Default: autodetect a CP210x board (USB 10C4:EA60)",
    )
    serve.add_argument(
        "--seated-total-min",
        type=float,
        default=0.6,
        help="minimum second.total (sum of 0..1 norms) counted as seated (default: 0.6)",
    )
    serve.add_argument(
        "--seated-min-channels",
        type=int,
        default=1,
        help="channels pressed in >= 25%% of a second's frames needed to look seated (default: 1)",
    )
    serve.add_argument(
        "--seated-enter-s",
        type=int,
        default=2,
        help="seconds in a row that must look seated before seated turns true (default: 2)",
    )
    serve.add_argument(
        "--seated-leave-s",
        type=int,
        default=3,
        help="seconds in a row that must look empty before seated turns false (default: 3)",
    )
    serve.add_argument(
        "--layout",
        type=Path,
        default=DEFAULT_LAYOUT_PATH,
        help="SensorLayout JSON (default: seeds/sensor_layout.json)",
    )
    serve.add_argument("--mock-seed", type=int, help="random seed for --source mock")
    serve.add_argument(
        "--db",
        type=Path,
        default=DEFAULT_DB_PATH,
        help="SQLite file for sessions and per-second records (default: data/sitsense.db)",
    )
    serve.add_argument(
        "--no-db", action="store_true", help="keep everything in memory; nothing is saved"
    )
    serve.add_argument(
        "--away-timeout",
        type=float,
        default=30,
        help="seconds the seat may stay empty before the session ends (default: 30)",
    )
    serve.add_argument("--log-level", default="info", choices=["debug", "info", "warning"])

    from posture_server.cli.collect import add_arguments

    raw = sub.add_parser(
        "import-raw", help="turn measured-seconds CSVs into training data for posture-eval"
    )
    raw.add_argument("out", type=Path, help="output folder (participant data: keep it out of git)")
    raw.add_argument("csv", type=Path, nargs="+", help="measured-seconds CSV files")
    raw.add_argument("--layout", type=Path, default=DEFAULT_LAYOUT_PATH)
    raw.add_argument("--seated-total-min", type=float, default=0.6)

    collect = sub.add_parser(
        "collect", help="guide a subject through labelled data collection (stop serve first)"
    )
    add_arguments(collect)

    openapi = sub.add_parser("openapi", help="write the REST API's OpenAPI document")
    openapi.add_argument(
        "--out",
        type=Path,
        default=DEFAULT_OPENAPI_PATH,
        help="output file (default: contracts/openapi.json); '-' prints to stdout",
    )
    return parser


def serve(args: argparse.Namespace) -> None:
    import uvicorn

    from posture_server.adapters.http.app import create_app

    logging.basicConfig(
        level=args.log_level.upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    log = logging.getLogger(__name__)
    layout = load_layout(args.layout)
    channel_count = layout.frame_channels()
    baselines = {}
    if args.source == "mock":
        from posture_server.adapters.mock.source import MockSource

        source = MockSource(layout.seat, channel_count, seed=args.mock_seed)
    elif args.source == "replay":
        from posture_server.adapters.measured.reader import by_participant, read_measured
        from posture_server.adapters.measured.replay import ReplaySource, playlist
        from posture_server.collect.raw_import import baseline_of

        trials = read_measured(args.replay_file, channel_count)
        source = ReplaySource(playlist(trials, args.replay_hold, args.replay_participant))
        people = {seg.participant for seg in source.segments}
        baselines = {
            p: baseline_of(own, layout, args.seated_total_min)
            for p, own in by_participant(trials).items()
            if p in people
        }
        log.info("replaying %s: %s", args.replay_file, ", ".join(sorted(people)))
    else:
        from posture_server.adapters.serial.reader import SerialReader

        source = SerialReader(args.serial_port, channel_count)
    from posture_server.adapters.db.store import Store

    classifiers = {}
    standard = None
    if args.models_dir is not None:
        from posture_server.baseline.standard import (
            STANDARD_BASELINE_FILE,
            load_standard_baseline,
        )
        from posture_server.posture.model import load_models

        classifiers = load_models(args.models_dir, layout)
        path = args.models_dir / STANDARD_BASELINE_FILE
        if path.is_file():
            try:
                standard = load_standard_baseline(path, layout)
                log.info("standard baseline loaded: sitters without a Baseline are judged too")
            except ValueError as e:
                log.warning("standard baseline skipped: %s", e)
    # Replay renames the active profile and adds Baselines, so it never touches the database.
    in_memory = args.no_db or args.source == "replay"
    store = Store(":memory:" if in_memory else args.db, layout)
    log.info("storing to %s", "memory" if in_memory else args.db)
    from posture_server.sensors.presence import PresenceConfig

    app = create_app(
        source,
        layout,
        channel_count,
        args.seated_total_min,
        store,
        args.away_timeout,
        classifiers,
        PresenceConfig(args.seated_min_channels, args.seated_enter_s, args.seated_leave_s),
        standard,
    )
    if args.model is not None:
        app.state.monitor.set_model(args.model)
    if args.source == "replay":
        from posture_server.adapters.measured.replay import seat_participants

        seat_participants(source, app.state.hub, store, baselines)
    uvicorn.run(
        app, host=args.host, port=args.port_http, log_level=args.log_level, access_log=False
    )


def import_raw(args: argparse.Namespace) -> None:
    from posture_server.adapters.measured.reader import read_measured
    from posture_server.collect.raw_import import import_trials

    layout = load_layout(args.layout)
    trials = [t for path in args.csv for t in read_measured(path, layout.frame_channels())]
    written = import_trials(trials, layout, args.out, args.seated_total_min)
    print(f"{len({t.participant for t in trials})} participants, {written} sessions -> {args.out}")


def write_openapi(out: Path) -> None:
    import json
    import sys

    from posture_server.adapters.http.app import create_app
    from posture_server.adapters.mock.source import MockSource

    layout = load_layout()
    channel_count = layout.frame_channels()
    app = create_app(MockSource(layout.seat, channel_count, seed=0), layout, channel_count)
    text = json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"
    if str(out) == "-":
        sys.stdout.write(text)
    else:
        out.write_text(text, encoding="utf-8")


def main(argv: list[str] | None = None) -> None:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command == "serve":
        if not 1 <= args.port_http <= 65535:
            parser.error("--port-http must be between 1 and 65535")
        if args.seated_total_min < 0:
            parser.error("--seated-total-min must be >= 0")
        if args.away_timeout <= 0:
            parser.error("--away-timeout must be > 0")
        if min(args.seated_min_channels, args.seated_enter_s, args.seated_leave_s) < 1:
            parser.error("--seated-min-channels, --seated-enter-s, --seated-leave-s must be >= 1")
        if args.serial_port and args.source != "serial":
            parser.error("--serial-port only applies to --source serial")
        if (args.source == "replay") != (args.replay_file is not None):
            parser.error("--source replay and --replay-file go together")
        if args.replay_hold < 1:
            parser.error("--replay-hold must be >= 1")
        if args.models_dir is not None and not args.models_dir.is_dir():
            parser.error(f"--models-dir {args.models_dir} is not a folder")
        try:
            serve(args)
        except (ValueError, OSError) as e:
            raise SystemExit(f"error: {e}") from e
        except Exception as e:
            from posture_server.sessions.monitor import MonitorError

            if isinstance(e, MonitorError):
                raise SystemExit(f"error: {e.message}") from e
            raise
    elif args.command == "collect":
        from posture_server.cli.collect import run

        if args.serial_port and args.source != "serial":
            parser.error("--serial-port only applies to --source serial")
        if args.seated_total_min < 0:
            parser.error("--seated-total-min must be >= 0")
        if min(args.rounds, args.prep_sec, args.measure_sec, args.calibration_sec) < 1:
            parser.error("--rounds, --prep-sec, --measure-sec and --calibration-sec must be >= 1")
        run(args)
    elif args.command == "import-raw":
        try:
            import_raw(args)
        except (ValueError, OSError) as e:
            raise SystemExit(f"error: {e}") from e
    elif args.command == "openapi":
        write_openapi(args.out)


if __name__ == "__main__":
    main()
