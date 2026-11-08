"""Writes collected seconds as feature CSVs plus a ``posture-eval`` manifest.

Layout under the output folder::

    manifest.yaml            one entry per session (``manifest.mock.yaml`` for the mock source)
    raw/<session_id>.csv     one row per measured second

Both are read by ``posture-eval`` (see its README, "입력 파일 형식"). The manifest is only ever
appended to, so several subjects can be collected into one folder.
"""

from __future__ import annotations

import csv
import hashlib
import re
from pathlib import Path

SUBJECT_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,32}")
MANIFEST_HEADER = "version: 1\nsessions:\n"
_SESSION_ID_LINE = re.compile(r"^\s*-\s*session_id:\s*(\S+)\s*$", re.MULTILINE)


def check_subject(subject: str) -> str:
    """Subject ids are anonymous codes such as U01; they end up in file names."""
    if not SUBJECT_PATTERN.fullmatch(subject):
        raise ValueError("subject must be 1-32 characters of letters, digits, '_' or '-'")
    return subject


def session_id(subject: str, label: str, round_: int) -> str:
    return f"{subject}-{label}-{round_}"


def existing_session_ids(manifest: Path) -> set[str]:
    if not manifest.is_file():
        return set()
    return set(_SESSION_ID_LINE.findall(manifest.read_text(encoding="utf-8")))


def write_session(
    out_dir: Path,
    manifest_name: str,
    subject: str,
    label: str,
    round_: int,
    rows: list[dict[str, float | int | None]],
) -> Path:
    """Write one session CSV and append its manifest entry. Refuses to overwrite."""
    if not rows:
        raise ValueError("no rows to write")
    sid = session_id(subject, label, round_)
    manifest = out_dir / manifest_name
    if sid in existing_session_ids(manifest):
        raise FileExistsError(f"session {sid} is already in {manifest}")
    csv_path = out_dir / "raw" / f"{sid}.csv"
    if csv_path.exists():
        raise FileExistsError(f"{csv_path} already exists")
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    columns = list(rows[0])
    with open(csv_path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(columns)
        for row in rows:
            writer.writerow("" if row[c] is None else row[c] for c in columns)
    digest = hashlib.sha256(csv_path.read_bytes()).hexdigest()
    entry = (
        f"  - session_id: {sid}\n"
        f"    subject_id: {subject}\n"
        f"    label: {label}\n"
        f"    file: raw/{sid}.csv\n"
        f"    sha256: {digest}\n"
    )
    if not manifest.is_file():
        manifest.write_text(MANIFEST_HEADER, encoding="utf-8")
    with open(manifest, "a", encoding="utf-8") as f:
        f.write(entry)
    return csv_path
