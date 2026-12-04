"""Heatmap CNN for the 13-sensor seat (``posture-eval seat13-cnn``).

Each 0.5 s sample's 13 seat values are spread onto a ``SIZE x SIZE`` pressure heatmap of the
5x5 seat grid (a normalized Gaussian kernel around each sensor, like the dashboard's pressure
map). Input config A gives one channel (the values ``x``, no Baseline needed), C gives two (``x``
and ``d`` = x minus the person's upright). A small CNN learns the posture from that image.

Training uses PyTorch (dependency group ``cnn``: ``uv run --group cnn ...``). The exported
folder holds plain arrays (``model.npz``: the heatmap operator and the weights) and
``meta.json``, so posture-server runs the same network with numpy alone
(posture-server ``posture/cnn.py``). ``forward_numpy`` here is that same computation; the export
checks it against PyTorch.

Network (``ARCH``): conv3x3(in->16) ReLU, conv3x3(16->16) ReLU, maxpool2, conv3x3(16->32) ReLU,
maxpool2, flatten, linear(32*5*5 -> 64) ReLU, dropout, linear(64 -> classes).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from posture_eval.runner.artifact import SCHEMA_VERSION
from posture_eval.seat13 import CHANNELS, CLASS_ORDER, feature_columns
from posture_eval.seat13_export import DEFAULT_LAYOUT, server_columns

ARCH = "heatmap-cnn-1"
SIZE = 20  # heatmap pixels per side (two 2x pools -> 5x5)
SIGMA = 0.6  # Gaussian width in sensor-grid cells


def heatmap_operator(layout: dict, channels=CHANNELS, size: int = SIZE, sigma: float = SIGMA):
    """(size*size, n) matrix: heatmap pixels from the n seat values in ``channels`` order.

    Each pixel is a weighted mean of the sensors (weights sum to 1), so a uniform seat gives a
    uniform image. Row 0 of the image is the seat's row 0 (front), column 0 the sitter's left.
    """
    seat = layout["seat"]
    pos = {
        s["channel"]: (s["row"], s["col"]) for s in seat["sensors"] if s.get("channel") is not None
    }
    rows, cols = seat["rows"], seat["cols"]
    centers = np.array([pos[c] for c in channels], dtype=float)  # (n, 2) in grid cells
    yy = (np.arange(size) + 0.5) * rows / size - 0.5
    xx = (np.arange(size) + 0.5) * cols / size - 0.5
    py, px = np.meshgrid(yy, xx, indexing="ij")
    d2 = (py.reshape(-1, 1) - centers[:, 0]) ** 2 + (px.reshape(-1, 1) - centers[:, 1]) ** 2
    w = np.exp(-d2 / (2 * sigma**2))
    return w / w.sum(axis=1, keepdims=True)


def to_images(features: np.ndarray, operator: np.ndarray, input_config: str) -> np.ndarray:
    """``samples()`` rows [x, d] -> (N, channels, SIZE, SIZE) heatmaps."""
    n = len(CHANNELS)
    x, d = features[:, :n], features[:, n:]
    parts = {"A": [x], "B": [d], "C": [x, d]}
    size = int(round(np.sqrt(operator.shape[0])))
    maps = [(v @ operator.T).reshape(-1, size, size) for v in parts[input_config]]
    return np.stack(maps, axis=1).astype(np.float32)


def _conv(x: np.ndarray, w: np.ndarray, b: np.ndarray) -> np.ndarray:
    """3x3 convolution, padding 1 (PyTorch Conv2d semantics). x (N,C,H,W), w (O,C,3,3)."""
    xp = np.pad(x, ((0, 0), (0, 0), (1, 1), (1, 1)))
    win = np.lib.stride_tricks.sliding_window_view(xp, (3, 3), axis=(2, 3))  # N,C,H,W,3,3
    return np.einsum("nchwij,ocij->nohw", win, w, optimize=True) + b[None, :, None, None]


def _pool(x: np.ndarray) -> np.ndarray:
    n, c, h, w = x.shape
    return x.reshape(n, c, h // 2, 2, w // 2, 2).max(axis=(3, 5))


def forward_numpy(p: dict[str, np.ndarray], images: np.ndarray) -> np.ndarray:
    """Logits (N, classes) of the exported weights ``p`` on heatmaps (N, C, SIZE, SIZE)."""
    relu = lambda a: np.maximum(a, 0)  # noqa: E731
    h = relu(_conv(images, p["c1_w"], p["c1_b"]))
    h = _pool(relu(_conv(h, p["c2_w"], p["c2_b"])))
    h = _pool(relu(_conv(h, p["c3_w"], p["c3_b"])))
    h = relu(h.reshape(len(h), -1) @ p["f1_w"].T + p["f1_b"])
    return h @ p["f2_w"].T + p["f2_b"]


def _torch_net(in_ch: int, n_classes: int):
    import torch.nn as nn

    return nn.Sequential(
        nn.Conv2d(in_ch, 16, 3, padding=1), nn.ReLU(),
        nn.Conv2d(16, 16, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
        nn.Flatten(), nn.Linear(32 * (SIZE // 4) ** 2, 64), nn.ReLU(), nn.Dropout(0.3),
        nn.Linear(64, n_classes),
    )


def resolve_device(device: str = "cpu") -> str:
    """``auto`` -> ``mps`` (Apple GPU) when PyTorch can use it, else ``cpu``."""
    if device != "auto":
        return device
    import torch

    return "mps" if torch.backends.mps.is_available() else "cpu"


def train(
    images: np.ndarray, labels: list[str], *, epochs: int = 30, seed: int = 0,
    device: str = "cpu",
    progress: Callable[[int, int, float], None] | None = None,
):
    """Fit the CNN; returns the exported weights (numpy) and the class order.

    ``device`` ``cpu`` (default) is the computation behind every CPU result so far; ``mps``
    (Apple GPU) or ``auto`` is about 10x faster but not equal digit for digit, so compare
    settings trained on the same device. The weights come back to the CPU for the export.

    ``progress(epoch, epochs, mean batch loss)`` is called after each epoch (logging only: it
    reads losses already computed and draws no random numbers)."""
    import torch

    device = resolve_device(device)
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    classes = [c for c in CLASS_ORDER if c in set(labels)]
    y = np.array([classes.index(c) for c in labels])
    net = _torch_net(images.shape[1], len(classes))
    opt = torch.optim.Adam(net.parameters(), lr=1e-3, weight_decay=1e-4)
    loss_fn = torch.nn.CrossEntropyLoss()
    x_t = torch.from_numpy(images)
    y_t = torch.from_numpy(y)
    on_cpu = device == "cpu"
    if not on_cpu:
        net.to(device)
        x_t, y_t = x_t.to(device), y_t.to(device)
    for epoch in range(epochs):
        net.train()
        losses = []
        for idx in np.array_split(rng.permutation(len(y)), max(1, len(y) // 256)):
            if not on_cpu:
                idx = torch.from_numpy(idx).to(device)
            opt.zero_grad()
            loss = loss_fn(net(x_t[idx]), y_t[idx])
            loss.backward()
            opt.step()
            if progress is not None:
                losses.append(loss.detach())
        if progress is not None:
            progress(epoch + 1, epochs, float(torch.stack(losses).mean()))
    net.eval()
    if not on_cpu:
        net.to("cpu")
        x_t = torch.from_numpy(images)
    layers = [m for m in net if hasattr(m, "weight")]
    names = ["c1", "c2", "c3", "f1", "f2"]
    params = {}
    for name, m in zip(names, layers, strict=True):
        params[f"{name}_w"] = m.weight.detach().numpy().astype(np.float32)
        params[f"{name}_b"] = m.bias.detach().numpy().astype(np.float32)
    with torch.no_grad():
        check = net(x_t[:256]).numpy()
    if not np.allclose(check, forward_numpy(params, images[:256]), atol=1e-3):
        raise RuntimeError("numpy forward does not match PyTorch")
    return params, classes


def predict(params: dict[str, np.ndarray], classes: list[str], images: np.ndarray) -> list[str]:
    return [classes[i] for i in forward_numpy(params, images).argmax(axis=1)]


def export(
    params: dict[str, np.ndarray],
    classes: list[str],
    operator: np.ndarray,
    out_dir: Path,
    *,
    input_config: str,
    layout: dict,
    subjects: list[str],
    n_train: int,
    evaluation: dict | None,
) -> Path:
    """posture-server model folder: ``model.npz`` (operator + weights) and ``meta.json``."""
    out_dir.mkdir(parents=True, exist_ok=False)
    np.savez(out_dir / "model.npz", heatmap=operator.astype(np.float32), **params)
    meta = {
        "schema_version": SCHEMA_VERSION,
        "model": "cnn",
        "arch": ARCH,
        "input_config": input_config,
        "feature_columns": server_columns(list(CHANNELS), layout, input_config),
        "classes": classes,
        "trained_subjects": subjects,
        "n_samples": n_train,
        "evaluation": evaluation,
        "source": "seat13",
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    (out_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return out_dir


def default_layout() -> dict:
    return json.loads(DEFAULT_LAYOUT.read_text(encoding="utf-8"))


__all__ = [
    "ARCH", "SIZE", "export", "feature_columns", "forward_numpy", "heatmap_operator", "predict",
    "to_images", "train", "default_layout",
]
