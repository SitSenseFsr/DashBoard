"""Background thread that owns the serial port: autodetect → open → read → reconnect.

Port handling mirrors ``seat-firmware/bench/fsr-connection-test/monitor/monitor.py``.

The ESP32 can stop sending while the USB port stays open (seen on the cushion rig: no frame
for minutes, port still there). Reopening the port brings the frames back, so after
``REOPEN_AFTER_S`` without a frame the reader closes the port and opens it again.
"""

from __future__ import annotations

import logging
import threading
import time

import serial
from serial.tools import list_ports

from posture_server.adapters.serial.protocol import parse_frame
from posture_server.adapters.source import STALE_AFTER_S, RawCallback, SerialState

log = logging.getLogger(__name__)

try:  # POSIX: a port that comes back half-ready after a USB reset fails in tcsetattr
    import termios

    OPEN_ERRORS: tuple[type[BaseException], ...] = (
        serial.SerialException,
        OSError,
        termios.error,
    )
except ImportError:  # Windows
    OPEN_ERRORS = (serial.SerialException, OSError)

ESP32_VID = 0x10C4  # Silicon Labs CP210x
ESP32_PID = 0xEA60
BAUDRATE = 115200
READ_TIMEOUT_S = 0.1
MAX_BUFFER = 8192
RETRY_S = 1.0
REOPEN_AFTER_S = 5.0  # port open but silent this long: close and open it again


def find_esp32_port() -> str | None:
    port = next(
        (p for p in list_ports.comports() if p.vid == ESP32_VID and p.pid == ESP32_PID), None
    )
    return None if port is None else port.device


class SerialReader:
    name = "serial"

    def __init__(self, port: str | None = None, channel_count: int = 16) -> None:
        self.port = port  # None = autodetect
        self.state = SerialState("searching", None)
        self._channel_count = channel_count
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._on_raw: RawCallback | None = None
        self._ever_connected = False
        self._reported_search = False

    def start(self, on_raw: RawCallback) -> None:
        self._on_raw = on_raw
        self._thread = threading.Thread(target=self._run, name="serial-reader", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=3)

    def _open(self) -> serial.Serial | None:
        device = self.port or find_esp32_port()
        if device is None:
            if not self._reported_search:
                log.info("serial: no ESP32 port (USB %04X:%04X); searching", ESP32_VID, ESP32_PID)
                self._reported_search = True
            return None
        connection = serial.Serial()
        connection.port, connection.baudrate, connection.timeout = device, BAUDRATE, READ_TIMEOUT_S
        connection.dtr, connection.rts = False, False
        try:
            connection.open()
            connection.reset_input_buffer()
        except OPEN_ERRORS as exc:
            if not self._reported_search:
                log.warning("serial: cannot open %s: %s; retrying", device, exc)
                self._reported_search = True
            return None
        log.info("serial: connected to %s", device)
        self._reported_search = False
        self._ever_connected = True
        self.state.set_status("connected", device)
        return connection

    def _run(self) -> None:
        connection: serial.Serial | None = None
        buffer = bytearray()
        stale = False
        try:
            while not self._stop.is_set():
                if connection is None:
                    self.state.set_status(
                        "disconnected" if self._ever_connected else "searching", None
                    )
                    connection = self._open()
                    if connection is None:
                        self._stop.wait(RETRY_S)
                        continue
                    buffer.clear()
                    last_received = time.monotonic()
                    stale = False
                try:
                    buffer.extend(connection.read(max(1, min(connection.in_waiting, MAX_BUFFER))))
                    while b"\n" in buffer:
                        line, _, rest = buffer.partition(b"\n")
                        buffer = bytearray(rest)
                        values = parse_frame(line, self._channel_count)
                        if values is None:
                            continue
                        last_received = time.monotonic()
                        self.state.record_frame(last_received)
                        if stale:
                            log.info("serial: data resumed")
                            stale = False
                        if self._on_raw is not None:
                            self._on_raw(values)
                    if len(buffer) > MAX_BUFFER:
                        buffer.clear()
                    silent = time.monotonic() - last_received
                    if not stale and silent > STALE_AFTER_S:
                        log.warning("serial: port open but no frame for %.0f s", STALE_AFTER_S)
                        stale = True
                    if silent > REOPEN_AFTER_S:
                        log.warning(
                            "serial: no frame for %.0f s; reopening %s", silent, connection.port
                        )
                        connection.close()
                        connection = None
                        continue
                except (serial.SerialException, OSError) as exc:
                    log.warning("serial: lost %s: %s", connection.port, exc)
                    try:
                        connection.close()
                    except Exception:  # noqa: BLE001 - closing a dead port may raise anything
                        pass
                    connection = None
                    self.state.set_status("disconnected", None)
                    self._stop.wait(RETRY_S)
        finally:
            if connection is not None:
                connection.close()
