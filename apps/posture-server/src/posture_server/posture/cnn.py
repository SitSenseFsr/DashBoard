"""Heatmap CNN classifier: a model folder with ``model.npz`` instead of ``model.joblib``.

``posture-eval seat13-cnn --export`` writes it (posture-eval ``seat13_cnn.py``). The 13 seat
values of the second (``x_`` columns, and ``d_`` for input config C) are spread onto a pressure
heatmap by the stored operator (``heatmap``: pixels x sensors), and a small CNN gives the
posture. Only numpy runs here: the file holds plain arrays (no pickled code), and the network
is fixed by ``meta.json`` ``arch``.
"""

from __future__ import annotations

from typing import Any

import numpy as np

ARCHS = ("heatmap-cnn-1",)
WEIGHTS = ("c1_w", "c1_b", "c2_w", "c2_b", "c3_w", "c3_b", "f1_w", "f1_b", "f2_w", "f2_b")


def _conv(x: np.ndarray, w: np.ndarray, b: np.ndarray) -> np.ndarray:
    """3x3 convolution with padding 1, as PyTorch Conv2d. x (N,C,H,W), w (O,C,3,3)."""
    xp = np.pad(x, ((0, 0), (0, 0), (1, 1), (1, 1)))
    win = np.lib.stride_tricks.sliding_window_view(xp, (3, 3), axis=(2, 3))
    return np.einsum("nchwij,ocij->nohw", win, w, optimize=True) + b[None, :, None, None]


def _pool(x: np.ndarray) -> np.ndarray:
    n, c, h, w = x.shape
    return x.reshape(n, c, h // 2, 2, w // 2, 2).max(axis=(3, 5))


def forward(p: dict[str, np.ndarray], images: np.ndarray) -> np.ndarray:
    """Logits (N, classes) of heatmaps (N, C, H, W). Same network as posture-eval ``ARCH``."""
    h = np.maximum(_conv(images, p["c1_w"], p["c1_b"]), 0)
    h = _pool(np.maximum(_conv(h, p["c2_w"], p["c2_b"]), 0))
    h = _pool(np.maximum(_conv(h, p["c3_w"], p["c3_b"]), 0))
    h = np.maximum(h.reshape(len(h), -1) @ p["f1_w"].T + p["f1_b"], 0)
    return h @ p["f2_w"].T + p["f2_b"]


class HeatmapCnn:
    """sklearn-like wrapper (``classes_``, ``predict_proba``) over the stored arrays.

    Input rows are the model's ``feature_columns`` values: n seat values (``x_``), then n more
    (``d_``) for a two-channel model. Each group of n becomes one heatmap channel.
    """

    def __init__(self, arrays: dict[str, np.ndarray], classes: list[str], n_columns: int) -> None:
        missing = [k for k in ("heatmap", *WEIGHTS) if k not in arrays]
        if missing:
            raise ValueError(f"model.npz lacks {missing}")
        self._p = {k: np.asarray(arrays[k], dtype=np.float32) for k in WEIGHTS}
        self._op = np.asarray(arrays["heatmap"], dtype=np.float32)  # (pixels, sensors)
        pixels, sensors = self._op.shape
        self._size = int(round(pixels**0.5))
        channels = self._p["c1_w"].shape[1]
        if self._size**2 != pixels or n_columns != channels * sensors:
            raise ValueError("model.npz heatmap does not match feature_columns")
        if self._p["f2_w"].shape[0] != len(classes):
            raise ValueError("model.npz output does not match meta.json classes")
        self._channels = channels
        self._sensors = sensors
        self.classes_ = np.array(classes)

    def predict_proba(self, x: Any) -> np.ndarray:
        rows = np.asarray(x, dtype=np.float32)
        groups = rows.reshape(len(rows), self._channels, self._sensors)
        images = (groups @ self._op.T).reshape(len(rows), self._channels, self._size, self._size)
        logits = forward(self._p, images)
        e = np.exp(logits - logits.max(axis=1, keepdims=True))
        return e / e.sum(axis=1, keepdims=True)

    def predict(self, x: Any) -> np.ndarray:
        return self.classes_[self.predict_proba(x).argmax(axis=1)]
