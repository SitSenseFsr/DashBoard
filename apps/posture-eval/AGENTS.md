# AGENTS.md (posture-eval)

앱의 책임 경계, 입력 파일 형식, 실행 방법은 [README.md](README.md)에 있다. 이 파일에는 README에 없는 것만 적는다.

## 보고하기 전에 돌린다

```bash
uv run pytest -q
uv run ruff check .
```

이 폴더에서 실행한다. 결과와 함께, 실제 측정 데이터(`datasets/manifest.yaml`)로 `run`을 돌려 봤는지 안 돌려 봤는지를 보고한다.

## 자주 틀리는 지점

- f1~f5와 Baseline 변화량을 이 앱에서 계산하지 않는다. `data/dataset.py`는 CSV의 열을 이름으로 고르기만 한다. 값이 필요하면 `posture-server`의 `export-features`를 바꾼다.
- 테스트용 합성 데이터는 `tests/` 안에서만 만들고 `datasets/`나 `artifacts/`에 쓰지 않는다. 합성 데이터로 낸 점수를 모델 성능으로 보고하지 않는다.
- `augment`가 만든 증강 참가자(`AUG-`로 시작)는 학습에만 쓴다. 시험 참가자로 넣지 않고, 증강 참가자에 대한 점수를 성능으로 보고하지 않는다. 출력은 `datasets/raw/` 아래처럼 git에서 빠지는 곳에 둔다.
- 자세 목록(`labels.py`)의 원본은 `posture-server`다. 그쪽이 바뀌면 같이 고친다.
- 모든 분할은 참가자 단위다. 행 단위로 무작위 분할하는 코드를 넣지 않는다(설계서 4.2.2).
