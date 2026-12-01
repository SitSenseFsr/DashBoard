import pytest

from posture_server.adapters.serial.protocol import frame_pattern, parse_frame, parse_line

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


def test_parse_frame_reads_the_32_channel_firmware():
    """MUX 1 (C0..C15) then MUX 2 (C16..C31)."""
    values = list(range(100, 132))
    assert parse_frame(line(values), 32) == tuple(values)
    # a layout without back sensors keeps the seat channels only
    assert parse_frame(line(values), 16) == tuple(values[:16])


def test_parse_frame_reads_the_16_channel_firmware():
    """Firmware from before the back MUX: C16 and later are 0."""
    values = list(range(100, 116))
    assert parse_frame(line(values), 16) == tuple(values)
    assert parse_frame(line(values), 32) == tuple(values) + (0,) * 16


@pytest.mark.parametrize("count", [15, 17, 20, 31, 33])
def test_parse_frame_rejects_a_cut_line(count):
    assert parse_frame(line([1] * count), 16) is None
    assert parse_frame(line([1] * count), 32) is None


def test_parse_frame_rejects_out_of_range_values():
    assert parse_frame(line([1] * 31 + [4096]), 32) is None
    # also when the bad value is on a channel the layout does not use
    assert parse_frame(line([1] * 31 + [4096]), 16) is None
