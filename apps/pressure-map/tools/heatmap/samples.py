"""테스트용 4x4 예시값과 raw_frames.csv 읽기.

예시값은 정규화(0~1) 값이고 손으로 정한 가상값이다. 실측이 아니다.
배열의 행은 config의 행 순서(0행 = 뒤쪽 엉덩이, 3행 = 앞쪽 허벅지),
열은 사용자 기준 왼쪽부터다.
"""
import csv
from pathlib import Path

import numpy as np

from .config import ADC_MAX, SENSOR_IDS

SAMPLES = {
    "기준 착석": [
        [0.30, 0.62, 0.62, 0.30],
        [0.40, 0.85, 0.85, 0.40],
        [0.28, 0.45, 0.45, 0.28],
        [0.12, 0.22, 0.22, 0.12],
    ],
    "좌측 기울임": [
        [0.50, 0.88, 0.45, 0.12],
        [0.62, 0.97, 0.55, 0.18],
        [0.42, 0.58, 0.30, 0.10],
        [0.20, 0.28, 0.14, 0.05],
    ],
    "전방 기울임": [
        [0.08, 0.25, 0.25, 0.08],
        [0.22, 0.55, 0.55, 0.22],
        [0.42, 0.75, 0.75, 0.42],
        [0.38, 0.62, 0.62, 0.38],
    ],
    "후방 기울임": [
        [0.55, 0.95, 0.95, 0.55],
        [0.42, 0.70, 0.70, 0.42],
        [0.12, 0.22, 0.22, 0.12],
        [0.02, 0.06, 0.06, 0.02],
    ],
}


def sample(name):
    """예시 자세의 16개 값. 순서는 SENSOR_IDS(S01~S16)와 같다."""
    return np.asarray(SAMPLES[name], float).ravel()


def load_frame(path, index=None, time_s=None):
    """raw_frames.csv에서 한 시점의 S01~S16을 읽어 0~1로 돌려준다.

    index는 데이터 행 번호(0부터, 음수는 뒤에서부터)다. time_s를 주면 pc_time 열에서
    그 값과 가장 가까운 행을 고른다. 둘 다 없으면 마지막 행을 쓴다.
    """
    with Path(path).open(newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        raise ValueError(f"{path}: 데이터 행이 없다")
    missing = [s for s in SENSOR_IDS if s not in rows[0]]
    if missing:
        raise ValueError(f"{path}: 열이 없다: {', '.join(missing)}")
    if time_s is not None:
        times = np.array([float(r["pc_time"]) for r in rows])
        row = rows[int(np.abs(times - time_s).argmin())]
    else:
        row = rows[-1 if index is None else index]
    return np.clip(np.array([float(row[s]) for s in SENSOR_IDS]) / ADC_MAX, 0.0, 1.0)
