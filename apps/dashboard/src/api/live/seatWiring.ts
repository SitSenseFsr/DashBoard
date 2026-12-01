import type { HelloMessage, SensorGrid } from "./types";

/**
 * 실제 ESP32 방석의 좌판 배선 순서를 의자 **정면에서 본** 모습으로 적은 것(화면에는 mirrorCols로 좌우를 뒤집어 앉은 사람 시점으로 그린다).
 * 위가 뒤(엉덩이 쪽), 왼쪽이 앉은 사람의 오른쪽이다.
 *
 *          뒤
 *   C9  C8  | C1  C0
 *   C11 C10 | C3  C2
 *   C13 C12 | C5  C4
 *   C15 C14 | C7  C6
 *          앞
 *
 * 아바타·무게중심·균형은 앉은 사람 기준(row 0 = 앞, col 0 = 앉은 사람의 왼쪽)이 필요해 rotateSeat180으로 돌려 쓴다.
 *
 * 4×4가 아닌 배치(좌판 13개, seeds/sensor_layout_seat13.json)는 서버 배치가 이미 실제 배선이다. 앉은 사람 기준으로
 * 적혀 있으니 정면 모습이 되게 180도만 돌린다. 13개 배치를 정면에서 보면 다음과 같다.
 *
 *              뒤
 *       C3  C1  C0
 *   C8              C5
 *   C9      C14     C2
 *   C11             C4
 *   C12     C6      C7
 *              앞
 */
export const SERIAL_SEAT_CHANNELS: readonly (readonly number[])[] = [
  [9, 8, 1, 0],
  [11, 10, 3, 2],
  [13, 12, 5, 4],
  [15, 14, 7, 6],
];

/** 4×4 좌판인가(예전 방석 배선 순서를 다시 놓는 배치) */
function isFourByFour(seat: SensorGrid): boolean {
  return seat.rows === SERIAL_SEAT_CHANNELS.length && seat.cols === SERIAL_SEAT_CHANNELS[0].length;
}

/**
 * 이 hello의 좌판을 의자 정면에서 본 모습으로 다시 놓는가: ESP32 시리얼에서 온 좌판이거나, 4×4가 아닌 배치(좌판 13개)일 때.
 * 13개 배치는 샘플(mock)·재생(replay)에서도 실제 의자와 같은 모습으로 보이게 늘 정면 모습으로 그린다.
 */
export function usesSerialSeatWiring(hello: HelloMessage | null): boolean {
  const seat = hello?.layout?.seat;
  return Boolean(seat) && (hello?.source === "serial" || !isFourByFour(seat!));
}

/**
 * 시리얼 hello의 좌판을 의자 정면에서 본 모습으로 바꾼 hello. 4×4면 채널을 실제 배선 위치로 바꾼다. 센서 id는 채널을 따라간다(C9 자리에는 서버에서
 * C9였던 센서의 id). 기준 자세 평균처럼 서버가 id로 보내는 값이 같은 센서에 붙게 하기 위해서다.
 * 4×4 배치의 샘플(mock)·재생(replay)은 서버 배치로 값을 만들었으므로 바꾸지 않는다.
 */
export function withSerialSeatWiring(hello: HelloMessage): HelloMessage {
  if (!usesSerialSeatWiring(hello)) return hello;
  const seat = hello.layout.seat;
  // 4×4가 아닌 배치는 서버 배치(앉은 사람 기준)를 정면 모습으로 돌리기만 한다
  if (!isFourByFour(seat)) return { ...hello, layout: { ...hello.layout, seat: rotateSeat180(seat) } };
  const idOf = new Map(seat.sensors.flatMap((s) => (s.channel === null ? [] : [[s.channel, s.id] as const])));
  const sensors = seat.sensors.map((s) => {
    if (s.channel === null) return s;
    const channel = SERIAL_SEAT_CHANNELS[s.row][s.col];
    return { ...s, channel, id: idOf.get(channel) ?? s.id };
  });
  return { ...hello, layout: { ...hello.layout, seat: { ...seat, sensors } } };
}

/**
 * 격자의 좌우만 뒤집는다. 정면에서 본 좌판(store의 hello)을 화면에 그릴 때 앉은 사람 시점으로 바꾸는 데 쓴다.
 *
 * 화면(센서 값 카드, /sensors, 압력 분포)은 앉은 사람 시점으로 그린다: 위가 뒤(엉덩이·어깨 쪽), 왼쪽이 앉은 사람의 왼쪽.
 * 13개 배치를 이 시점으로 보면 다음과 같다.
 *
 *              뒤
 *       C0  C1  C3
 *   C5              C8
 *   C2      C14     C9
 *   C4              C11
 *   C7      C6      C12
 *              앞
 */
export function mirrorCols(grid: SensorGrid): SensorGrid {
  return { ...grid, sensors: grid.sensors.map((s) => ({ ...s, col: grid.cols - 1 - s.col })) };
}

/**
 * 앉은 사람 기준 격자(row 0 = 앞)의 앞뒤만 뒤집어 위가 뒤인 앉은 사람 시점으로 그린다. 좌우는 그대로(왼쪽 = 앉은 사람의 왼쪽).
 */
export function flipRows(grid: SensorGrid): SensorGrid {
  return { ...grid, sensors: grid.sensors.map((s) => ({ ...s, row: grid.rows - 1 - s.row })) };
}

/**
 * 정면에서 본 격자 ↔ 앉은 사람 기준 격자(row 0 = 앞, col 0 = 앉은 사람의 왼쪽). 180도 돌리기라 두 번 하면 제자리다.
 */
export function rotateSeat180(grid: SensorGrid): SensorGrid {
  return { ...grid, sensors: grid.sensors.map((s) => ({ ...s, row: grid.rows - 1 - s.row, col: grid.cols - 1 - s.col })) };
}
