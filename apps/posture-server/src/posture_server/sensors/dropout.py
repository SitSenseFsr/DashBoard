"""Contact dropouts: a channel that reads exactly 0 because the FSR and its jumper wire lost
contact (#85). Measured data showed such zeros on single channels for 1–2 s, sometimes a whole
10 s trial, while the other sensors were loaded.

- A 0 in a frame is a dropout only when at least half of the other channels read above
  ``LOADED_MIN``. A frame of all zeros (empty chair) is real and stays as it is.
- The 1-second median of a channel ignores its dropout samples. If fewer than half of the
  frames are valid, the channel is missing for that second.
- A missing channel keeps its last valid median for up to ``HOLD_SECONDS``; after that it reads
  0 until the contact comes back. Missing channels are reported so the dashboard and
  Calibration can warn.
- The hold is short on purpose. A channel that really loses its load when the sitter changes
  posture without standing up looks the same as a dropout, so it keeps the previous posture's
  value for the whole hold and the posture is judged that much late. 2 s covers the 1–2 s
  flickers; a contact that stays lost longer reads 0, as it did after the hold before.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

import math
import statistics
from collections.abc import Sequence

LOADED_MIN = 50
HOLD_SECONDS = 2


def dropout_channels(raw: Sequence[int], channels: Sequence[int]) -> set[int]:
    """Channels (among the wired ``channels``) whose 0 in this frame is a dropout rather than
    no pressure. Unwired channels are never judged."""
    zeros = [k for k in channels if raw[k] == 0]
    if not zeros or len(zeros) == len(channels):
        return set()
    out = set()
    for k in zeros:
        others = len(channels) - 1
        loaded = sum(1 for j in channels if j != k and raw[j] > LOADED_MIN)
        if loaded * 2 >= others:
            out.add(k)
    return out


def valid_medians(
    raws: Sequence[Sequence[int]], channel_count: int, channels: Sequence[int]
) -> list[int | None]:
    """Per-channel median over the frames, leaving out dropout samples. ``None`` when fewer
    than half of the frames are valid for that channel. Same rounding as the plain median."""
    if not raws:
        return [0] * channel_count
    drops = [dropout_channels(frame, channels) for frame in raws]
    out: list[int | None] = []
    for k in range(channel_count):
        values = [frame[k] for frame, d in zip(raws, drops, strict=True) if k not in d]
        if len(values) * 2 < len(raws):
            out.append(None)
        else:
            out.append(math.floor(statistics.median(values) + 0.5))
    return out


class DropoutFiller:
    """Fills missing channels with their last valid median, per stream (one per live server or
    collect run)."""

    def __init__(self, channel_count: int, hold_seconds: int = HOLD_SECONDS) -> None:
        self._last: list[int | None] = [None] * channel_count
        self._age = [0] * channel_count
        self._hold = hold_seconds

    def fill(self, medians: Sequence[int | None]) -> tuple[list[int], tuple[int, ...]]:
        """(median with missing channels filled, missing channel indices)."""
        out: list[int] = []
        missing: list[int] = []
        for k, m in enumerate(medians):
            if m is not None:
                self._last[k] = m
                self._age[k] = 0
                out.append(m)
                continue
            missing.append(k)
            self._age[k] += 1
            last = self._last[k]
            out.append(last if last is not None and self._age[k] <= self._hold else 0)
        return out, tuple(missing)
