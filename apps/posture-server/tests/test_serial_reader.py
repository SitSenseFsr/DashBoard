"""SerialReader against a pseudo-terminal standing in for the ESP32 (POSIX only)."""

import os
import sys
import threading
import time

import pytest

from posture_server.adapters.serial.reader import SerialReader

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="needs a POSIX pty")


def line(values) -> bytes:
    return ",".join(f"C{k}:{v}" for k, v in enumerate(values)).encode()


def test_reader_parses_split_and_bad_lines():
    master, slave = os.openpty()
    received: list[tuple[int, ...]] = []
    got_three = threading.Event()

    def on_raw(raw):
        received.append(raw)
        if len(received) >= 3:
            got_three.set()

    reader = SerialReader(port=os.ttyname(slave), channel_count=16)
    reader.start(on_raw)
    try:
        deadline = time.monotonic() + 3
        while reader.state.snapshot().status != "connected" and time.monotonic() < deadline:
            time.sleep(0.02)
        assert reader.state.snapshot().status == "connected"
        payload = (
            b"boot noise\r\n"
            + line([1] * 16)
            + b"\r\n"
            + line([4096] * 16)
            + b"\r\n"  # out of range: dropped
            + line([2] * 15)
            + b"\r\n"  # 15 channels: dropped
            + line([3] * 16)
            + b"\r\n"
        )
        full = payload + line([4] * 16) + b"\r\n"
        os.write(master, full[:37])  # split mid-line
        time.sleep(0.15)
        os.write(master, full[37:])
        assert got_three.wait(3)
        assert received == [(1,) * 16, (3,) * 16, (4,) * 16]
        snap = reader.state.snapshot()
        assert snap.port == os.ttyname(slave)
        assert snap.last_frame_ago_ms is not None
    finally:
        reader.stop()
        os.close(master)
        os.close(slave)


def test_reader_searches_when_port_missing():
    reader = SerialReader(port="/dev/does-not-exist-sitsense", channel_count=16)
    reader.start(lambda raw: None)
    try:
        time.sleep(0.2)
        snap = reader.state.snapshot()
        assert snap.status == "searching"
        assert snap.port is None
    finally:
        reader.stop()
