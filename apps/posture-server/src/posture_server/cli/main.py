"""``posture-server`` command line."""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

from posture_server import __version__
from posture_server.sensors.layout import DEFAULT_LAYOUT_PATH, load_layout

CHANNEL_COUNT = 16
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
        choices=["serial", "mock"],
        default="serial",
        help="frame source: ESP32 over USB serial, or synthetic frames (default: serial)",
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
    layout = load_layout(args.layout)
    if args.source == "mock":
        from posture_server.adapters.mock.source import MockSource

        source = MockSource(layout.seat, CHANNEL_COUNT, seed=args.mock_seed)
    else:
        from posture_server.adapters.serial.reader import SerialReader

        source = SerialReader(args.serial_port, CHANNEL_COUNT)
    from posture_server.adapters.db.store import Store

    store = Store(":memory:" if args.no_db else args.db, layout)
    logging.getLogger(__name__).info("storing to %s", "memory" if args.no_db else args.db)
    app = create_app(source, layout, CHANNEL_COUNT, args.seated_total_min, store, args.away_timeout)
    uvicorn.run(
        app, host=args.host, port=args.port_http, log_level=args.log_level, access_log=False
    )


def write_openapi(out: Path) -> None:
    import json
    import sys

    from posture_server.adapters.http.app import create_app
    from posture_server.adapters.mock.source import MockSource

    layout = load_layout()
    app = create_app(MockSource(layout.seat, CHANNEL_COUNT, seed=0), layout, CHANNEL_COUNT)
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
        if args.serial_port and args.source != "serial":
            parser.error("--serial-port only applies to --source serial")
        serve(args)
    elif args.command == "collect":
        from posture_server.cli.collect import run

        if args.serial_port and args.source != "serial":
            parser.error("--serial-port only applies to --source serial")
        if args.seated_total_min < 0:
            parser.error("--seated-total-min must be >= 0")
        if min(args.rounds, args.prep_sec, args.measure_sec, args.calibration_sec) < 1:
            parser.error("--rounds, --prep-sec, --measure-sec and --calibration-sec must be >= 1")
        run(args)
    elif args.command == "openapi":
        write_openapi(args.out)


if __name__ == "__main__":
    main()
