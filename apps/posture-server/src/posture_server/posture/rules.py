"""Interim posture rules against the personal Baseline, used until a trained model
(상세설계서 4.2, ``posture-eval``) is available.

The seat-only change from the Baseline decides the posture (설계서 3.3.3 변화량):

- f1 (left/right) moved more than its tolerance: P3 left (f1 up) or P4 right (f1 down)
- f2 (front/back) moved more than its tolerance: P1 forward (f2 up) or P2 backward (f2 down)
- both inside their tolerance: P0
- the larger move, relative to its tolerance, wins

Tolerance is ``max(MIN_DELTA, SIGMA_K * Baseline std)``. P5 (slumped) needs the back sensors,
so these rules never return it.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

from posture_server.baseline.model import Baseline
from posture_server.sensors.aggregate import SecondSummary

MIN_DELTA = 0.15
SIGMA_K = 3.0


def tolerances(baseline: Baseline) -> tuple[float, float]:
    return (
        max(MIN_DELTA, SIGMA_K * baseline.lr_std),
        max(MIN_DELTA, SIGMA_K * baseline.fb_std),
    )


def classify(s: SecondSummary, baseline: Baseline) -> str | None:
    """Posture id for one seated second, or None when not seated / no frames."""
    if not s.seated or s.frames == 0:
        return None
    t_lr, t_fb = tolerances(baseline)
    r_lr = (s.balance[0] - baseline.lr_mean) / t_lr
    r_fb = (s.balance[1] - baseline.fb_mean) / t_fb
    if abs(r_lr) < 1 and abs(r_fb) < 1:
        return "P0"
    if abs(r_lr) >= abs(r_fb):
        return "P3" if r_lr > 0 else "P4"
    return "P1" if r_fb > 0 else "P2"
