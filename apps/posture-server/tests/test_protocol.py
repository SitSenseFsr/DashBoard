import pytest

from posture_server.adapters.serial.protocol import frame_pattern, parse_line

PATTERN = frame_pattern(16)


def line(values) -> bytes:
    return ",".join(f"C{k}:{v}" for k, v in enumerate(values)).encode()


def test_valid_line():
    values = list(range(0, 1600, 100))
    assert parse_line(line(values), PATTERN) == tuple(values)


def test_trailing_crlf_and_spaces():
    assert parse_line(line([5] * 16) + b"\r\n", PATTERN) == (5,) * 16
    assert parse_line(b"  " + line([5] * 16) + b"\r", PATTERN) == (5,) * 16


@pytest.mark.parametrize("count", [15, 17])
def test_wrong_channel_count(count):
    assert parse_line(line([1] * count), PATTERN) is None


def test_non_numeric():
    raw = line([1] * 16).replace(b"C3:1", b"C3:x")
    assert parse_line(raw, PATTERN) is None
    assert parse_line(line([1] * 16).replace(b"C3:1", b"C3:-1"), PATTERN) is None


def test_value_over_4095_dropped():
    assert parse_line(line([4095] * 16), PATTERN) == (4095,) * 16
    assert parse_line(line([4095] * 15 + [4096]), PATTERN) is None


def test_channels_out_of_order_rejected():
    values = [f"C{k}:1" for k in range(16)]
    values[0], values[1] = values[1], values[0]
    assert parse_line(",".join(values).encode(), PATTERN) is None


def test_garbage_and_empty():
    assert parse_line(b"", PATTERN) is None
    assert parse_line(b"\xff\xfeboot", PATTERN) is None
