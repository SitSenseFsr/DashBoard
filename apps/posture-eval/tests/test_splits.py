import numpy as np
import pytest

from posture_eval.splits.subjects import holdout, leave_one_subject_out

SUBJECTS = ["a", "a", "b", "b", "c", "c"]


def test_loso_never_shares_a_subject():
    folds = list(leave_one_subject_out(SUBJECTS))
    assert [f[0] for f in folds] == ["a", "b", "c"]
    arr = np.array(SUBJECTS)
    for held_out, train, test in folds:
        assert set(arr[test]) == {held_out}
        assert held_out not in set(arr[train])
        assert len(train) + len(test) == len(SUBJECTS)


def test_loso_needs_two_subjects():
    with pytest.raises(ValueError, match="at least 2"):
        list(leave_one_subject_out(["a", "a"]))


def test_holdout():
    train, test = holdout(SUBJECTS, ["c"])
    assert list(test) == [4, 5] and list(train) == [0, 1, 2, 3]


@pytest.mark.parametrize("test_subjects", [["zzz"], [], ["a", "b", "c"]])
def test_holdout_rejects_bad_input(test_subjects):
    with pytest.raises(ValueError):
        holdout(SUBJECTS, test_subjects)
