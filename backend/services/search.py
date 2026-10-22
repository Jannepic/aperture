"""Strategie-Suche als Hintergrund-Job: starten → Fortschritt abfragen → Endtest einzelner Kandidaten.

Läuft in einem Thread im Backend-Prozess; Jobs liegen nur im Speicher (nach einem Neustart weg).
Raster (Kerzen je Markt + Zeitplan) werden zwischengespeichert – die zweite Suche startet sofort.
"""

import threading
import time as clock
import uuid
from dataclasses import dataclass, field

from domain.fastbacktest import DayGrid, build_grid
from domain.instruments import instrument
from domain.search import HOLDOUT, PRESETS, evaluate, run_search, timing
from services.market_data import load_candles

YEARS = list(range(2009, 2026))  # 2009 = Vorlauf für die Merkmale; holdout-Jahre werden nur im Endtest gerechnet
MAX_POINTS = 3000

_grids: dict[tuple[str, str], DayGrid] = {}
_grid_lock = threading.Lock()


@dataclass
class Job:
    id: str
    user: str
    symbols: list[str]
    cost_factor: float  # 1 = Standardkosten je Markt (domain/instruments.py)
    status: str = "running"  # running | done | error
    phase: str = "Kursdaten laden"
    done: int = 0
    total: int = 1
    started: float = field(default_factory=clock.time)
    finished: float | None = None
    points: list[list[float]] = field(default_factory=list)
    best: dict | None = None
    result: dict | None = None
    error: str | None = None
    holdout: dict[str, dict] = field(default_factory=dict)  # Kandidat → Ergebnis des Endtests

    def _sample(self) -> list[list[float]]:
        """Gleichmäßige Stichprobe für die Grafik – nicht nur die letzten Punkte."""
        step = max(1, len(self.points) // MAX_POINTS)
        return self.points[::step]

    def public(self) -> dict:
        return {
            "id": self.id, "status": self.status, "phase": self.phase, "done": self.done, "total": self.total,
            "seconds": round((self.finished or clock.time()) - self.started, 1), "symbols": self.symbols,
            "cost_factor": self.cost_factor, "points": self._sample(), "best": self.best,
            "result": self.result, "error": self.error, "holdout": self.holdout,
        }


_jobs: dict[str, Job] = {}


def _grids_for(symbols: list[str], job: Job) -> dict[tuple[str, str], DayGrid]:
    out = {}
    needed = [(s, PRESETS[k]) for s in symbols for k in instrument(s).timings]  # nur passende Zeitpläne je Markt
    job.total = len(needed)
    for i, (symbol, preset) in enumerate(needed):
        job.phase, job.done = f"Raster bauen: {symbol} · {preset.label}", i
        with _grid_lock:
            key = (symbol, preset.key)
            if key not in _grids:
                _grids[key] = build_grid(load_candles(symbol, YEARS), timing(preset, symbol))
            out[key] = _grids[key]
    return out


def _run(job: Job) -> None:
    try:
        grids = _grids_for(job.symbols, job)

        def progress(phase: str, done: int, total: int, new_points: list[list[float]], best: dict | None) -> None:
            job.phase, job.done, job.total, job.best = phase, done, total, best
            job.points.extend(new_points)

        res = run_search(grids, job.cost_factor, on_progress=progress)
        job.result = {"n_tested": res.n_tested, "chance_t": res.chance_t,
                      "candidates": [{k: v for k, v in c.items() if k != "_key"} for c in res.candidates],
                      "periods": {"dev": "2010–2019", "val": "2020–2022", "holdout": f"{HOLDOUT[0]}–{YEARS[-1]}"}}
        job._keys = {c["id"]: tuple(c["_key"]) for c in res.candidates}  # type: ignore[attr-defined]
        job.phase, job.status = "Fertig", "done"
    except Exception as e:  # noqa: BLE001 – Fehler gehören in den Job, nicht in einen toten Thread
        job.status, job.error = "error", str(e)
    finally:
        job.finished = clock.time()


def start_search(user: str, symbols: list[str], cost_factor: float) -> Job:
    running = [j for j in _jobs.values() if j.user == user and j.status == "running"]
    if running:
        return running[0]  # pro User nur eine Suche gleichzeitig
    job = Job(id=uuid.uuid4().hex[:12], user=user, symbols=symbols, cost_factor=cost_factor)
    _jobs[job.id] = job
    threading.Thread(target=_run, args=(job,), daemon=True).start()
    return job


def get_job(job_id: str, user: str) -> Job:
    job = _jobs.get(job_id)
    if job is None or job.user != user:
        raise LookupError("Suche nicht gefunden (nach einem Backend-Neustart sind Suchen weg)")
    return job


def latest_job(user: str) -> Job | None:
    mine = [j for j in _jobs.values() if j.user == user]
    return max(mine, key=lambda j: j.started) if mine else None


def run_holdout(job: Job, candidate_id: str) -> dict:
    """Endtest: Kandidat EINMAL auf 2023–2025. Wiederholte Klicks liefern dasselbe Ergebnis (wird gemerkt)."""
    if job.status != "done" or not job.result:
        raise ValueError("Die Suche ist noch nicht fertig")
    if candidate_id in job.holdout:
        return job.holdout[candidate_id]
    cand = next((c for c in job.result["candidates"] if c["id"] == candidate_id), None)
    if cand is None:
        raise LookupError("Kandidat nicht gefunden")
    g = _grids[job._keys[candidate_id]]  # type: ignore[attr-defined]
    job.holdout[candidate_id] = evaluate(g, cand["spec"]["sessions"][0], HOLDOUT, job.cost_factor)
    return job.holdout[candidate_id]
