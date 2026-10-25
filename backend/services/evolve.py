"""Evolution als Hintergrund-Job: starten → Fortschritt abfragen → Ergebnisse lesen.

Gleiche Struktur wie services/search.py. Nutzt die schon geladenen Kursraster (DayGrid) mit.
"""

import threading
import time as clock
import uuid
from dataclasses import dataclass, field

from domain.evolve import evolve as run_evolve
from domain.fastbacktest import DayGrid, build_grid
from domain.instruments import instrument
from domain.search import PRESETS, timing
from services.market_data import load_candles

YEARS = list(range(2009, 2026))

_grids: dict[tuple[str, str], DayGrid] = {}
_grid_lock = threading.Lock()


@dataclass
class EvolveJob:
    id: str
    user: str
    symbols: list[str]
    cost_factor: float
    generations: int
    pop_size: int
    status: str = "running"
    phase: str = "Kursdaten laden"
    gen_done: int = 0
    gen_total: int = 1
    started: float = field(default_factory=clock.time)
    finished: float | None = None
    best: dict | None = None
    result: dict | None = None
    error: str | None = None
    history: list[dict] = field(default_factory=list)

    def public(self) -> dict:
        return {
            "id": self.id, "status": self.status, "phase": self.phase,
            "gen_done": self.gen_done, "gen_total": self.gen_total,
            "seconds": round((self.finished or clock.time()) - self.started, 1),
            "symbols": self.symbols, "cost_factor": self.cost_factor,
            "generations": self.generations, "pop_size": self.pop_size,
            "best": self.best, "result": self.result, "error": self.error,
            "history": self.history,
        }


_jobs: dict[str, EvolveJob] = {}


def _grids_for(symbols: list[str], job: EvolveJob) -> dict[tuple[str, str], DayGrid]:
    out = {}
    needed = [(s, PRESETS[k]) for s in symbols for k in instrument(s).timings]
    job.gen_total = job.generations
    for i, (symbol, preset) in enumerate(needed):
        job.phase = f"Raster bauen: {symbol} · {preset.label}"
        with _grid_lock:
            key = (symbol, preset.key)
            if key not in _grids:
                _grids[key] = build_grid(load_candles(symbol, YEARS), timing(preset, symbol))
            out[key] = _grids[key]
    return out


def _run(job: EvolveJob) -> None:
    try:
        grids = _grids_for(job.symbols, job)

        def progress(phase: str, gen_done: int, gen_total: int, best: dict | None) -> None:
            job.phase, job.gen_done, job.gen_total, job.best = phase, gen_done, gen_total, best

        res = run_evolve(grids, generations=job.generations, pop_size=job.pop_size,
                         cost_factor=job.cost_factor, on_progress=progress)
        job.result = {
            "n_evaluated": res.n_evaluated, "chance_t": res.chance_t,
            "candidates": res.candidates,
            "periods": {"dev": "2010–2019", "val": "2020–2022"},
        }
        job.history = res.history
        job.phase, job.status = "Fertig", "done"
    except Exception as e:  # noqa: BLE001
        job.status, job.error = "error", str(e)
    finally:
        job.finished = clock.time()


def start_evolve(user: str, symbols: list[str], cost_factor: float,
                 generations: int = 40, pop_size: int = 200) -> EvolveJob:
    running = [j for j in _jobs.values() if j.user == user and j.status == "running"]
    if running:
        return running[0]
    job = EvolveJob(id=uuid.uuid4().hex[:12], user=user, symbols=symbols,
                    cost_factor=cost_factor, generations=generations, pop_size=pop_size)
    _jobs[job.id] = job
    threading.Thread(target=_run, args=(job,), daemon=True).start()
    return job


def get_evolve_job(job_id: str, user: str) -> EvolveJob:
    job = _jobs.get(job_id)
    if job is None or job.user != user:
        raise LookupError("Evolution nicht gefunden")
    return job


def latest_evolve_job(user: str) -> EvolveJob | None:
    mine = [j for j in _jobs.values() if j.user == user]
    return max(mine, key=lambda j: j.started) if mine else None
