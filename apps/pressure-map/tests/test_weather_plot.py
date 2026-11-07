from tools.heatmap.weather_plot import main


def test_writes_png(tmp_path):
    out = tmp_path / "compare.png"
    main(["--out", str(out), "--edge", "fade"])
    assert out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
