"""보간 방법 4가지를 일기도 형식으로 비교하는 그림을 만든다.

행은 예시 자세 4종, 열은 원본 4x4와 방법 4가지다. 채운 등치선 10단계,
0.2/0.4/0.6/0.8 등치선과 값 라벨, 센서 위치 점을 그린다. 색상표는 jet, 범위는 0~1 고정이다.
그림에서 위쪽이 좌판 앞(허벅지), 왼쪽이 사용자 기준 왼쪽이다.

실행(앱 폴더에서): uv run python -m tools.heatmap.weather_plot
"""
import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib import font_manager  # noqa: E402

from .config import COLS, ROWS, SENSOR_X, SENSOR_Y, grid_axes, sensor_xy  # noqa: E402
from .samples import SAMPLES, sample  # noqa: E402
from .weather_interp import EDGES, to_grid  # noqa: E402

APP_DIR = Path(__file__).resolve().parents[2]
DEFAULT_OUT = APP_DIR / "outputs" / "heatmap" / "weather_compare.png"

FILL_LEVELS = np.linspace(0.0, 1.0, 11)
LINE_LEVELS = (0.2, 0.4, 0.6, 0.8)
CMAP = "jet"

# (열 제목, method, 파라미터)
COLUMNS = [
    ("IDW (p=2)", "idw", {"p": 2.0}),
    ("Cressman (4회 스캔)", "cressman", {}),
    ("Barnes (2회 패스, gamma=0.3)", "barnes", {"passes": 2, "gamma": 0.3}),
    ("정규 크리깅 (spherical)", "kriging", {"variogram_model": "spherical"}),
]

KOREAN_FONTS = ("AppleGothic", "Apple SD Gothic Neo", "Malgun Gothic", "NanumGothic",
                "Noto Sans CJK KR", "Noto Sans KR")


def use_korean_font():
    names = {f.name for f in font_manager.fontManager.ttflist}
    found = [n for n in KOREAN_FONTS if n in names]
    if found:
        plt.rcParams["font.family"] = found[0]
    plt.rcParams["axes.unicode_minus"] = False


def cell_edges(centers):
    """센서 중심 사이의 중간점을 칸 경계로 쓰고 바깥 경계는 0과 1로 둔다."""
    c = np.asarray(centers, float)
    return np.concatenate([[0.0], (c[:-1] + c[1:]) / 2, [1.0]])


def draw_raw(ax, values):
    """원본 4x4를 칸 단위 색으로 그린다. 색은 등치선 그림과 같은 10단계다."""
    norm = matplotlib.colors.BoundaryNorm(FILL_LEVELS, plt.get_cmap(CMAP).N)
    ax.pcolormesh(cell_edges(SENSOR_X), cell_edges(SENSOR_Y), values.reshape(ROWS, COLS),
                  cmap=CMAP, norm=norm, edgecolors="white", linewidth=0.5)
    for (x, y), v in zip(sensor_xy(), values, strict=True):
        ax.text(x, y, f"{v:.2f}", ha="center", va="center", fontsize=6.5,
                color="white" if v < 0.25 or v > 0.75 else "black")


def draw_map(ax, z):
    """채운 등치선, 라벨 등치선, 센서 점."""
    g = grid_axes(z.shape[0])
    filled = ax.contourf(g, g, z, levels=FILL_LEVELS, cmap=CMAP, vmin=0.0, vmax=1.0)
    lines = ax.contour(g, g, z, levels=LINE_LEVELS, colors="black", linewidths=0.6)
    ax.clabel(lines, fmt="%.1f", fontsize=6.5, inline=True)
    s = sensor_xy()
    ax.scatter(s[:, 0], s[:, 1], s=6, c="black", edgecolors="white", linewidths=0.4, zorder=3)
    return filled


def make_figure(edge="none", n=None):
    use_korean_font()
    names = list(SAMPLES)
    fig, axes = plt.subplots(len(names), 1 + len(COLUMNS),
                             figsize=(2.3 * (1 + len(COLUMNS)) + 0.8, 2.3 * len(names)),
                             constrained_layout=True)
    filled = None
    for r, name in enumerate(names):
        values = sample(name)
        draw_raw(axes[r, 0], values)
        for c, (_, method, params) in enumerate(COLUMNS, start=1):
            filled = draw_map(axes[r, c], to_grid(method, values, n=n, edge=edge, **params))
        axes[r, 0].set_ylabel(name, fontsize=10)
    for c, title in enumerate(["원본 4x4"] + [t for t, _, _ in COLUMNS]):
        axes[0, c].set_title(title, fontsize=9)
    for ax in axes.flat:
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1)
        ax.set_aspect("equal")
        ax.set_xticks([])
        ax.set_yticks([])
    for ax in axes[:, 0]:
        ax.set_yticks([0.05, 0.95], ["뒤", "앞"], fontsize=7)
    for ax in axes[-1, :]:
        ax.set_xticks([0.05, 0.95], ["왼", "오"], fontsize=7)
    cbar = fig.colorbar(filled, ax=axes, shrink=0.6, ticks=FILL_LEVELS)
    cbar.set_label("정규화 압력 (ADC / 4095)")
    edge_note = "가장자리 감쇠 없음" if edge == "none" else "가장자리 감쇠(fade)"
    fig.suptitle(f"좌판 압력 보간 비교 (48x48, {edge_note}). 예시값은 가상값이다", fontsize=11)
    return fig


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--edge", choices=EDGES, default="none")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)
    fig = make_figure(edge=args.edge)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, dpi=150)
    print(args.out)


if __name__ == "__main__":
    main()
