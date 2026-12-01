"""seat-firmware text protocol: one line per frame, ``C0:<v>,C1:<v>,...``.

The firmware sends 32 channels: MUX 1 (seat, C0..C15) then MUX 2 (back, C16..C31). Firmware
from before the back MUX sends only C0..C15. ``parse_frame`` reads both.

The pattern and the >4095 rule are the same as
``seat-firmware/bench/fsr-connection-test/monitor/monitor.py`` (``FRAME_PATTERN``).
"""

from __future__ import annotations

import re
from functools import cache

from posture_server.sensors.frame import ADC_MAX, MUX_CHANNELS

FIRMWARE_CHANNEL_COUNTS = (2 * MUX_CHANNELS, MUX_CHANNELS)


@cache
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


def parse_frame(line: bytes, channel_count: int) -> tuple[int, ...] | None:
    """One firmware line as ``channel_count`` values, or None if it is not a whole frame.

    A line longer than ``channel_count`` loses its extra channels (32-channel firmware, layout
    without back sensors). Channels the firmware does not send are 0 (16-channel firmware).
    """
    for count in dict.fromkeys((channel_count, *FIRMWARE_CHANNEL_COUNTS)):
        values = parse_line(line, frame_pattern(count))
        if values is not None:
            return (values + (0,) * (channel_count - count))[:channel_count]
    return None
