"""SerialReader against a pseudo-terminal standing in for the ESP32 (POSIX only)."""

import os
import sys
import threading
import time

import pytest

from posture_server.adapters.serial import reader as reader_module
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


def test_reader_reopens_a_silent_port(monkeypatch):
    """The ESP32 stopped sending while the port stayed open; reopening brought frames back."""
    monkeypatch.setattr(reader_module, "STALE_AFTER_S", 0.1)
    monkeypatch.setattr(reader_module, "REOPEN_AFTER_S", 0.3)
    master, slave = os.openpty()
    opened = 0
    real_open = SerialReader._open

    def counting_open(self):
        nonlocal opened
        connection = real_open(self)
        if connection is not None:
            opened += 1
        return connection

    monkeypatch.setattr(SerialReader, "_open", counting_open)
    received: list[tuple[int, ...]] = []
    got = threading.Event()

    def on_raw(raw):
        received.append(raw)
        got.set()

    reader = SerialReader(port=os.ttyname(slave), channel_count=16)
    reader.start(on_raw)
    try:
        deadline = time.monotonic() + 3
        while opened < 2 and time.monotonic() < deadline:
            time.sleep(0.02)
        assert opened >= 2  # silent for longer than REOPEN_AFTER_S: opened again
        os.write(master, line([7] * 16) + b"\r\n")
        assert got.wait(3)
        assert received[-1] == (7,) * 16
    finally:
        reader.stop()
        os.close(master)
        os.close(slave)


def test_reader_keeps_retrying_when_open_fails_in_termios(monkeypatch):
    """After a USB reset the port reappeared but tcsetattr failed (termios.error, not OSError);
    the reader thread died and the sensor stayed disconnected until a restart."""
    import termios

    attempts = 0

    class HalfReadyPort:
        def __init__(self):
            self.port = self.baudrate = self.timeout = self.dtr = self.rts = None

        def open(self):
            nonlocal attempts
            attempts += 1
            raise termios.error(22, "Invalid argument")

    monkeypatch.setattr(reader_module, "RETRY_S", 0.02)
    monkeypatch.setattr(reader_module.serial, "Serial", HalfReadyPort)
    reader = SerialReader(port="/dev/cu.usbserial-test", channel_count=16)
    reader.start(lambda raw: None)
    try:
        deadline = time.monotonic() + 2
        while attempts < 3 and time.monotonic() < deadline:
            time.sleep(0.02)
        assert attempts >= 3
        assert reader._thread.is_alive()
    finally:
        reader.stop()
