"""Result stabilization (상세설계서 4.3.2): majority of the last 5 valid predictions.

No posture is confirmed before 5 valid predictions. A tie keeps the previously confirmed
posture (or, before the first confirmation, the most recent of the tied ones).

Pure logic: no database or framework imports.
"""

from __future__ import annotations

from collections import Counter, deque

WINDOW = 5


class MajorityVote:
    def __init__(self, window: int = WINDOW) -> None:
        self.window = window
        self._recent: deque[str] = deque(maxlen=window)
        self.confirmed: str | None = None

    def reset(self) -> None:
        """Forget everything (the seat was left, or the user changed)."""
        self._recent.clear()
        self.confirmed = None

    def push(self, prediction: str) -> str | None:
        self._recent.append(prediction)
        if len(self._recent) < self.window:
            return None
        counts = Counter(self._recent)
        best = max(counts.values())
        tied = [p for p, c in counts.items() if c == best]
        if len(tied) == 1:
            self.confirmed = tied[0]
        elif self.confirmed not in tied:
            self.confirmed = next(p for p in reversed(self._recent) if p in tied)
        return self.confirmed
