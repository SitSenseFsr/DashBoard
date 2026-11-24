"""Frame source that plays a measured-seconds CSV back at 20 Hz (``serve --source replay``).

For looking at recorded or augmented data in the dashboard, and at what the active model
decides on it. Everything after the frames is the normal server: 1-second median, features,
classifier, 5-vote majority, deviation time, alerts.

Each participant is played in turn: reference posture first, then the other postures in id
order, every trial ``hold`` times in a row, then the chair is empty for a few seconds. Then the
next participant. The list repeats until the server stops.

When the participant changes, ``on_person`` is called (from the source thread) so the server
can switch to that participant's Baseline. ``second_note`` tells which participant and posture
were playing in a given second; the server adds it to the ``second`` message as ``replay``.
"""

from __future__ import annotations

import dataclasses
import random
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass

from posture_server.adapters.db.store import Store
from posture_server.adapters.http.live import LiveHub
from posture_server.adapters.measured.reader import Trial, by_participant
from posture_server.adapters.source import RawCallback, SerialState
from posture_server.baseline.model import Baseline
from posture_server.sensors.frame import ADC_MAX

FRAMES_PER_SECOND = 20
RAMP_FRAMES = 6  # glide from the previous second over 0.3 s so the picture does not jump
GAP_SECONDS = 4  # empty chair between participants
JITTER = 3  # ADC counts of noise on values that are neither 0 nor clipped


@dataclass(frozen=True)
class Segment:
    participant: str
    label: str | None  # None: the empty chair between participants
    seconds: tuple[tuple[int, ...], ...]


def playlist(
    trials: list[Trial], hold: int = 2, participants: list[str] | None = None
) -> list[Segment]:
    """Segments in play order. ``participants`` picks and orders people (default: file order)."""
    people = by_participant(trials)
    order = participants or list(people)
    unknown = [p for p in order if p not in people]
    if unknown:
        raise ValueError(f"participants not in the file: {unknown}")
    channel_count = len(trials[0].seconds[0])
    empty = (tuple([0] * channel_count),) * GAP_SECONDS
    out = []
    for participant in order:
        first = min(t.session for t in people[participant])
        seen: set[str] = set()
        for trial in sorted(
            (t for t in people[participant] if t.session == first), key=lambda t: t.label
        ):
            if trial.label in seen:  # one trial per posture is enough to look at
                continue
            seen.add(trial.label)
            out.append(Segment(participant, trial.label, trial.seconds * hold))
        out.append(Segment(participant, None, empty))
    return out


def frames_of(
    prev: tuple[int, ...], row: tuple[int, ...], rng: random.Random
) -> list[tuple[int, ...]]:
    """The 20 frames of one second. Their per-channel median is ``row`` within the jitter."""
    frames = []
    for i in range(FRAMES_PER_SECOND):
        k = min(1.0, (i + 1) / RAMP_FRAMES)
        frame = []
        for a, b in zip(prev, row, strict=True):
            if k == 1 and b in (0, ADC_MAX):  # no contact and clipped stay exact
                frame.append(b)
            else:
                v = a + (b - a) * k + (rng.uniform(-JITTER, JITTER) if b not in (0, ADC_MAX) else 0)
                frame.append(max(0, min(ADC_MAX, round(v))))
        frames.append(tuple(frame))
    return frames


class ReplaySource:
    name = "replay"

    def __init__(self, segments: list[Segment], seed: int = 0) -> None:
        if not segments:
            raise ValueError("nothing to replay")
        self.state = SerialState("connected", "replay")
        self.segments = segments
        self.on_person: Callable[[str], None] | None = None
        self._rng = random.Random(seed)
        self._notes: dict[int, tuple[str, str | None]] = {}  # second start (s) -> who, posture
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self, on_raw: RawCallback) -> None:
        self._thread = threading.Thread(
            target=self._run, args=(on_raw,), name="replay-source", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=3)

    def second_note(self, start_ms: int) -> dict[str, str | None] | None:
        """``{"participant", "posture"}`` of the second starting at ``start_ms``; posture is
        None while the chair is empty between participants."""
        note = self._notes.get(start_ms // 1000)
        return None if note is None else {"participant": note[0], "posture": note[1]}

    def _run(self, on_raw: RawCallback) -> None:
        # Rows start on wall-clock seconds, the same boundaries the server's 1 s clock cuts at.
        second = int(time.time()) + 1
        prev = tuple([0] * len(self.segments[0].seconds[0]))
        person = None
        while not self._stop.is_set():
            for seg in self.segments:
                if seg.participant != person:
                    person = seg.participant
                    if self.on_person is not None:
                        self.on_person(person)
                for row in seg.seconds:
                    if time.time() - second > 2:  # fell far behind (e.g. laptop sleep): resync
                        second = int(time.time()) + 1
                    self._notes[second] = (seg.participant, seg.label)
                    self._notes.pop(second - 30, None)
                    for i, frame in enumerate(frames_of(prev, row, self._rng)):
                        delay = second + i / FRAMES_PER_SECOND - time.time()
                        if delay > 0 and self._stop.wait(delay):
                            return
                        if self._stop.is_set():
                            return
                        self.state.record_frame()
                        on_raw(frame)
                    prev = row
                    second += 1


def seat_participants(
    source: ReplaySource, hub: LiveHub, store: Store, baselines: dict[str, Baseline]
) -> None:
    """When the replayed participant changes, name the active profile after them and make
    their Baseline the active one. Only for an in-memory store: it rewrites the profile."""
    monitor = hub.monitor
    assert monitor is not None

    def seat(person: str) -> None:
        store.update_user(monitor.user_id, name=person)
        baseline = dataclasses.replace(baselines[person], user_id=monitor.user_id)
        store.insert_baseline(baseline, time.time_ns() // 1_000_000)
        monitor.baseline_changed(monitor.user_id)
        monitor.confirm()  # a replayed participant has no one to ask "is this you?"

    source.on_person = lambda person: hub.run_soon(lambda: seat(person))
