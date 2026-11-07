"""좌판 센서 배치와 격자 설정. 센서 좌표는 이 파일에만 둔다.

좌표계: 좌판을 0~1로 정규화한다. x는 사용자 기준 왼쪽(0)에서 오른쪽(1),
y는 뒤쪽 엉덩이(0)에서 앞쪽 허벅지(1)로 간다.
센서 S01~S16은 4x4로, 1행(S01~S04)이 뒤쪽, 4행(S13~S16)이 앞쪽이다.
각 행은 사용자 기준 왼쪽부터 번호를 매긴다. 인덱스 = 행 * 4 + 열.

실제 좌표(cm)가 정해지면 SEAT_SIZE_CM과 SENSOR_X_CM, SENSOR_Y_CM을 채운다.
그러면 SENSOR_XY가 cm 값을 좌판 크기로 나눈 정규화 좌표로 바뀐다.
"""
import numpy as np

ROWS, COLS = 4, 4
SENSOR_IDS = [f"S{i:02d}" for i in range(1, ROWS * COLS + 1)]

# 정규화 좌표의 센서 중심(열 방향 x, 행 방향 y)
SENSOR_X = (0.15, 0.383, 0.617, 0.85)
SENSOR_Y = (0.15, 0.383, 0.617, 0.85)

# 실측 좌표. (가로, 세로) cm와 열/행별 센서 중심 cm. 정해지기 전에는 None으로 둔다.
SEAT_SIZE_CM = None
SENSOR_X_CM = None
SENSOR_Y_CM = None

GRID_SIZE = 48
ADC_MAX = 4095


def sensor_xy():
    """(16, 2) 배열. 행 i가 SENSOR_IDS[i]의 (x, y)다."""
    if SEAT_SIZE_CM is not None:
        xs = np.asarray(SENSOR_X_CM, float) / SEAT_SIZE_CM[0]
        ys = np.asarray(SENSOR_Y_CM, float) / SEAT_SIZE_CM[1]
    else:
        xs, ys = np.asarray(SENSOR_X), np.asarray(SENSOR_Y)
    gx, gy = np.meshgrid(xs, ys)
    return np.column_stack([gx.ravel(), gy.ravel()])


def grid_axes(n=GRID_SIZE):
    """격자 셀 중심의 1차원 좌표. x와 y에 같이 쓴다."""
    return (np.arange(n) + 0.5) / n


def grid_xy(n=GRID_SIZE):
    """(n*n, 2) 배열. 행 우선(y가 바깥 반복)이라 reshape(n, n)하면 [y, x]가 된다."""
    g = grid_axes(n)
    gx, gy = np.meshgrid(g, g)
    return np.column_stack([gx.ravel(), gy.ravel()])
