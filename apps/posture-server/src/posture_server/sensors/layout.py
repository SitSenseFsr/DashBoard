"""SensorLayout: which frame channel sits where on the seat and back grids.

The seed file lives at ``seeds/sensor_layout.json`` in the app folder. Row 0 is the front
of the seat (top of the back), col 0 is the sitter's left. A grid may leave cells without a
sensor (``seeds/sensor_layout_seat13.json`` puts 13 sensors on a 5x5 grid).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from posture_server.sensors.frame import MUX_CHANNELS

DEFAULT_LAYOUT_PATH = Path(__file__).resolve().parents[3] / "seeds" / "sensor_layout.json"


@dataclass(frozen=True)
class Sensor:
    id: str
    channel: int | None
    row: int
    col: int


@dataclass(frozen=True)
class Grid:
    rows: int
    cols: int
    sensors: tuple[Sensor, ...]

    def connected(self) -> tuple[Sensor, ...]:
        return tuple(s for s in self.sensors if s.channel is not None)

    def left_channels(self) -> list[int]:
        """Channels left of the middle column (S_L in f1).

        An odd grid's middle column is in neither half.
        """
        return [s.channel for s in self.connected() if s.col < (self.cols - 1) / 2]

    def right_channels(self) -> list[int]:
        return [s.channel for s in self.connected() if s.col > (self.cols - 1) / 2]

    def front_channels(self) -> list[int]:
        """Channels in front of the middle row (S_F in f2).

        An odd grid's middle row is in neither half.
        """
        return [s.channel for s in self.connected() if s.row < (self.rows - 1) / 2]

    def back_channels(self) -> list[int]:
        return [s.channel for s in self.connected() if s.row > (self.rows - 1) / 2]

    def coordinates(self) -> dict[int, tuple[float, float]]:
        """Channel -> (x, y) in -1..1. x: left -1 → right +1, y: front -1 → back +1."""
        return {
            s.channel: (_to_unit(s.col, self.cols), _to_unit(s.row, self.rows))
            for s in self.connected()
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "rows": self.rows,
            "cols": self.cols,
            "sensors": [
                {"id": s.id, "channel": s.channel, "row": s.row, "col": s.col} for s in self.sensors
            ],
        }


@dataclass(frozen=True)
class SensorLayout:
    version: int
    seat: Grid
    back: Grid

    def to_dict(self) -> dict[str, Any]:
        return {"seat": self.seat.to_dict(), "back": self.back.to_dict()}

    def frame_channels(self) -> int:
        """Channels a frame needs for this layout: 16 (MUX 1), or 32 when a sensor is on MUX 2."""
        wired = [
            s.channel for s in (*self.seat.sensors, *self.back.sensors) if s.channel is not None
        ]
        return 2 * MUX_CHANNELS if any(c >= MUX_CHANNELS for c in wired) else MUX_CHANNELS

    def validate_channels(self, channel_count: int) -> None:
        """Raise ValueError if a sensor points outside ``frame.raw`` or two share a channel."""
        seen: dict[int, str] = {}
        for sensor in (*self.seat.sensors, *self.back.sensors):
            if sensor.channel is None:
                continue
            if not 0 <= sensor.channel < channel_count:
                raise ValueError(
                    f"{sensor.id}: channel {sensor.channel} outside 0..{channel_count - 1}"
                )
            if sensor.channel in seen:
                raise ValueError(
                    f"{sensor.id} and {seen[sensor.channel]} share channel {sensor.channel}"
                )
            seen[sensor.channel] = sensor.id


def _to_unit(index: int, size: int) -> float:
    if size <= 1:
        return 0.0
    return index / (size - 1) * 2 - 1


def _parse_grid(name: str, data: Any) -> Grid:
    if not isinstance(data, dict):
        raise ValueError(f"{name}: expected an object")
    rows, cols, items = data.get("rows"), data.get("cols"), data.get("sensors")
    if not (isinstance(rows, int) and rows > 0 and isinstance(cols, int) and cols > 0):
        raise ValueError(f"{name}: rows and cols must be positive integers")
    if not isinstance(items, list):
        raise ValueError(f"{name}: sensors must be a list")
    sensors = []
    ids: set[str] = set()
    for item in items:
        sid, channel, row, col = (item.get(k) for k in ("id", "channel", "row", "col"))
        if not isinstance(sid, str) or sid in ids:
            raise ValueError(f"{name}: sensor id {sid!r} missing or duplicated")
        if channel is not None and (not isinstance(channel, int) or isinstance(channel, bool)):
            raise ValueError(f"{sid}: channel must be an integer or null")
        if not (
            isinstance(row, int) and 0 <= row < rows and isinstance(col, int) and 0 <= col < cols
        ):
            raise ValueError(f"{sid}: row/col outside the {rows}x{cols} grid")
        ids.add(sid)
        sensors.append(Sensor(id=sid, channel=channel, row=row, col=col))
    return Grid(rows=rows, cols=cols, sensors=tuple(sensors))


def parse_layout(data: Any) -> SensorLayout:
    if not isinstance(data, dict):
        raise ValueError("layout: expected an object")
    return SensorLayout(
        version=int(data.get("version", 1)),
        seat=_parse_grid("seat", data.get("seat")),
        back=_parse_grid("back", data.get("back")),
    )


def load_layout(path: Path = DEFAULT_LAYOUT_PATH) -> SensorLayout:
    with open(path, encoding="utf-8") as f:
        return parse_layout(json.load(f))
