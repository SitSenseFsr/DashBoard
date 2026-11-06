from __future__ import annotations

from dataclasses import dataclass

ADC_MAX = 4095


@dataclass(frozen=True)
class Frame:
    """One validated frame. ``raw[k]`` is the 12-bit ADC value of channel C<k>."""

    t_ms: int
    seq: int
    raw: tuple[int, ...]
