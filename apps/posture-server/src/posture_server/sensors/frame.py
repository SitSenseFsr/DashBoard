from __future__ import annotations

from dataclasses import dataclass

ADC_MAX = 4095
MUX_CHANNELS = 16  # channels of one CD74HC4067: MUX 1 = C0..C15 (seat), MUX 2 = C16..C31 (back)


@dataclass(frozen=True)
class Frame:
    """One validated frame. ``raw[k]`` is the 12-bit ADC value of channel C<k>."""

    t_ms: int
    seq: int
    raw: tuple[int, ...]
