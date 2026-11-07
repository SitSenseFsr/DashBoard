"""Subject-wise splits: the same person never appears in both train and test."""

from __future__ import annotations

from collections.abc import Iterator, Sequence

import numpy as np


def leave_one_subject_out(
    subjects: Sequence[str],
) -> Iterator[tuple[str, np.ndarray, np.ndarray]]:
    """Yield ``(held_out_subject, train_idx, test_idx)`` for each subject."""
    arr = np.asarray(subjects)
    unique = sorted(set(arr))
    if len(unique) < 2:
        raise ValueError("leave-one-subject-out needs at least 2 subjects")
    for held_out in unique:
        test = arr == held_out
        yield held_out, np.flatnonzero(~test), np.flatnonzero(test)


def holdout(
    subjects: Sequence[str], test_subjects: Sequence[str]
) -> tuple[np.ndarray, np.ndarray]:
    """Train on everyone except ``test_subjects``; test on them."""
    arr = np.asarray(subjects)
    unknown = set(test_subjects) - set(arr)
    if unknown:
        raise ValueError(f"unknown test subjects: {sorted(unknown)}")
    if not test_subjects or set(test_subjects) == set(arr):
        raise ValueError("holdout needs at least one train and one test subject")
    test = np.isin(arr, list(test_subjects))
    return np.flatnonzero(~test), np.flatnonzero(test)
