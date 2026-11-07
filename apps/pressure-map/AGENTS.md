# AGENTS.md (pressure-map)

앱의 책임 경계, 보간 방법, 실행 방법은 [README.md](README.md)에 있다. 이 파일에는 README에 없는 것만 적는다.

작업 전에 [PLAN.md](PLAN.md)를 읽는다. 단계별 진행 상황, 사용자가 정한 작업 원칙, 다음 단계 후보가 있다.

## 보고하기 전에 돌린다

```bash
uv run pytest -q
uv run ruff check .
uv run python -m tools.heatmap.weather_plot
```

이 폴더에서 실행한다. 그림을 바꿨으면 생성된 PNG를 직접 열어 확인했는지 보고한다.

## 자주 틀리는 지점

- 센서 좌표를 `config.py` 밖에 다시 적지 않는다.
- 격자 배열은 `[y, x]`이고 0행이 뒤쪽이다. `imshow`로 그릴 때는 `origin="lower"`를 준다.
- 보간 값을 자세 분류 입력으로 쓰는 코드를 넣지 않는다.
- 예시값(`samples.py`)으로 낸 그림을 실측 결과로 보고하지 않는다.
