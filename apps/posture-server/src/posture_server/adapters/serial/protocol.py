"""seat-firmware text protocol: one line per frame, ``C0:<v>,C1:<v>,...,C15:<v>``.

The pattern and the >4095 rule are the same as
``seat-firmware/bench/fsr-connection-test/monitor/monitor.py`` (``FRAME_PATTERN``).
"""

from __future__ import annotations

import re

from posture_server.sensors.frame import ADC_MAX


def frame_pattern(channel_count: int) -> re.Pattern[bytes]:
    return re.compile(b",".join(b"C" + str(k).encode() + rb":(\d+)" for k in range(channel_count)))


def parse_line(line: bytes, pattern: re.Pattern[bytes]) -> tuple[int, ...] | None:
    """Raw ADC values of one line, or None if it does not match or a value exceeds 4095."""
    match = pattern.fullmatch(line.strip())
    if not match:
        return None
    values = tuple(int(v) for v in match.groups())
    if any(v > ADC_MAX for v in values):
        return None
    return values
