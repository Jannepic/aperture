"""Genetischer Algorithmus: Strategien entwickeln sich über Generationen.

Ablauf:
1. Zufällige Population aus allen Bausteinen (Ausbruch, Sweep, Abpraller, Rücksetzer)
2. Backtest jeder Strategie auf den Entwicklungsjahren (dev 2010–2019)
3. Die besten überleben (Turnier-Auswahl), Kreuzung + Mutation erzeugen Nachwuchs
4. Frisches Blut (10 %) verhindert, dass die Population in einem lokalen Optimum festhängt
5. Nach allen Generationen: Val-Prüfung (2020–2022) der besten Kandidaten

Overfitting-Bremsen:
- Fitness bestraft zu wenige Trades und zu viele Filter
- Nur Dev-Daten für die Evolution, Val erst am Ende
- Chance-Linie zeigt, ob Ergebnisse über Zufall liegen
"""

import math
import random
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import get_args

import numpy as np

from domain.fastbacktest import DayGrid, Params, simulate, summarize
from domain.features import PERIODS
from domain.instruments import cost_in_pips, instrument
from domain.search import KIND_LABEL, PRESETS, grid_setup, module_of, period_mask, verdict
from domain.strategy import FeatureFilter, FilterFeature

DEV = next((s, e) for s, e, n in PERIODS if n == "dev")
VAL = next((s, e) for s, e, n in PERIODS if n == "val")

KINDS = ("breakout", "sweep", "bounce", "pullback")
TARGET_RS = (0.8, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0)
BREAKEVENS = (None, 0.5, 1.0, 1.5)
MAX_STOPS = (15, 20, 30, 45, 60, 80)
BUFFERS = (0, 1, 2, 3, 5, 8)
SWEEP_VALS = (1, 2, 3, 5, 8)
STOP_BUFS = (0, 1, 2, 3, 5)
ZONES = (2, 5, 8, 12, 15, 20)
BREAKOUT_CONFIRMS = (1, 3, 5, 8, 12)
PULLBACK_ZONES = (2, 5, 8, 12, 18)
RANGE_BOUNDS = [(5, 30), (10, 40), (15, 60), (20, 80), (20, 100), (30, 150)]

POP_SIZE = 200
GENERATIONS = 40
TOURNAMENT_SIZE = 5
ELITE = 10
MUTATION_RATE = 0.3
TOP_VAL = 20
PER_GROUP = 3


# ── Filter-Bank: sinnvolle Filter aus Dev-Quantilen ──────

@dataclass
class FilterOption:
    feature: str
    mode: str
    min_val: float | None
    max_val: float | None


def build_filter_bank(g: DayGrid, dev_mask: np.ndarray) -> list[FilterOption]:
    out: list[FilterOption] = []
    for feat in g.features.columns:
        v = g.features[feat].to_numpy()[dev_mask]
        v = v[~np.isnan(v)]
        if len(v) < 100:
            continue
        if feat == "feat_weekday":
            for d in range(5):
                out.append(FilterOption(feat, "skip", float(d), float(d)))
            continue
        if feat == "feat_month":
            continue
        q = {p: round(float(np.quantile(v, p)), 3) for p in (0.15, 0.25, 0.4, 0.5, 0.6, 0.75, 0.85)}
        out += [
            FilterOption(feat, "skip", None, q[0.15]),
            FilterOption(feat, "skip", None, q[0.25]),
            FilterOption(feat, "skip", q[0.75], None),
            FilterOption(feat, "skip", q[0.85], None),
            FilterOption(feat, "only", None, q[0.5]),
            FilterOption(feat, "only", q[0.5], None),
            FilterOption(feat, "only", q[0.25], q[0.75]),
        ]
    return out


def _to_ff(fo: FilterOption) -> FeatureFilter:
    return FeatureFilter(feature=fo.feature, mode=fo.mode, min=fo.min_val, max=fo.max_val)


# ── Genom ─────────────────────────────────────────────────

@dataclass(frozen=True)
class Genome:
    symbol: str
    timing_key: str
    params: Params


def _scale(v: float, scale: float) -> float:
    return round(v * scale, 3) if scale != 1 else v


def _random_filters(fb: list[FilterOption], base: list[FeatureFilter], max_n: int = 2) -> tuple[FeatureFilter, ...]:
    n = random.choices([0, 1, 2], weights=[40, 40, 20])[0]
    n = min(n, max_n)
    used = {f.feature for f in base}
    extra: list[FeatureFilter] = []
    for _ in range(n):
        avail = [f for f in fb if f.feature not in used]
        if not avail:
            break
        fo = random.choice(avail)
        used.add(fo.feature)
        extra.append(_to_ff(fo))
    return tuple(list(base) + extra)


def random_genome(grids: dict, filter_banks: dict, setups: dict) -> Genome:
    key = random.choice(list(grids.keys()))
    symbol, timing_key = key
    sc, rel = setups[key]

    kind = random.choice(KINDS)
    tr = random.choice(TARGET_RS)
    be = random.choice(BREAKEVENS)
    if be and be >= tr:
        be = None
    ms = _scale(random.choice(MAX_STOPS), sc)

    if rel:
        from domain.search import OPEN_MAX, RANGE_REL
        lo_hi = random.choice(RANGE_REL)
        mn, mx = 0.1, 1_000_000
        base_f = [FeatureFilter(feature="feat_range_rel", mode="only", min=lo_hi[0], max=lo_hi[1])]
        ms = OPEN_MAX / sc
    else:
        rng = random.choice(RANGE_BOUNDS)
        mn, mx = rng
        base_f = []

    filters = _random_filters(filter_banks[key], base_f)

    if kind == "breakout":
        p = Params(_scale(random.choice(BUFFERS), sc), random.choice(("range_middle", "range_opposite")),
                   ms, tr, be, mn, mx, filters, "breakout")
    elif kind == "sweep":
        p = Params(0, "sweep_extreme", ms, tr, be, mn, mx, filters, "sweep",
                   _scale(random.choice(SWEEP_VALS), sc), _scale(random.choice(STOP_BUFS), sc))
    elif kind == "bounce":
        p = Params(0, "bounce_edge", ms, tr, be, mn, mx, filters, "bounce",
                   zone_pips=_scale(random.choice(ZONES), sc),
                   stop_buffer_pips=_scale(random.choice(STOP_BUFS), sc))
    else:
        p = Params(0, random.choice(("range_middle", "range_opposite")), ms, tr, be, mn, mx, filters,
                   "pullback", breakout_pips=_scale(random.choice(BREAKOUT_CONFIRMS), sc),
                   pullback_pips=_scale(random.choice(PULLBACK_ZONES), sc))
    return Genome(symbol, timing_key, p)


def mutate(g: Genome, filter_banks: dict, setups: dict) -> Genome:
    p = g.params
    sc, rel = setups[(g.symbol, g.timing_key)]
    fb = filter_banks[(g.symbol, g.timing_key)]
    d = dict(p.__dict__)
    what = random.choice(["target", "breakeven", "max_stop", "filter", "module_param", "range"])

    if what == "target":
        d["target_r"] = random.choice(TARGET_RS)
        if d["breakeven_at_r"] and d["breakeven_at_r"] >= d["target_r"]:
            d["breakeven_at_r"] = None
    elif what == "breakeven":
        be = random.choice(BREAKEVENS)
        d["breakeven_at_r"] = None if (be and be >= d["target_r"]) else be
    elif what == "max_stop":
        if not rel:
            d["max_stop_pips"] = _scale(random.choice(MAX_STOPS), sc)
    elif what == "filter":
        base = [f for f in p.filters if rel and f.feature == "feat_range_rel"]
        extra = [f for f in p.filters if not (rel and f.feature == "feat_range_rel")]
        act = random.choice(["add", "remove", "change"])
        if act == "add" and len(extra) < 3:
            used = {f.feature for f in extra}
            avail = [f for f in fb if f.feature not in used]
            if avail:
                extra.append(_to_ff(random.choice(avail)))
        elif act == "remove" and extra:
            extra.pop(random.randrange(len(extra)))
        elif act == "change" and extra:
            idx = random.randrange(len(extra))
            used = {f.feature for j, f in enumerate(extra) if j != idx}
            avail = [f for f in fb if f.feature not in used]
            if avail:
                extra[idx] = _to_ff(random.choice(avail))
        d["filters"] = tuple(base + extra)
    elif what == "module_param":
        if p.kind == "breakout":
            d["buffer_pips"] = _scale(random.choice(BUFFERS), sc)
            d["stop"] = random.choice(("range_middle", "range_opposite"))
        elif p.kind == "sweep":
            d["sweep_pips"] = _scale(random.choice(SWEEP_VALS), sc)
            d["stop_buffer_pips"] = _scale(random.choice(STOP_BUFS), sc)
        elif p.kind == "bounce":
            d["zone_pips"] = _scale(random.choice(ZONES), sc)
            d["stop_buffer_pips"] = _scale(random.choice(STOP_BUFS), sc)
        else:
            d["breakout_pips"] = _scale(random.choice(BREAKOUT_CONFIRMS), sc)
            d["pullback_pips"] = _scale(random.choice(PULLBACK_ZONES), sc)
            d["stop"] = random.choice(("range_middle", "range_opposite"))
    else:  # range
        if not rel:
            rng = random.choice(RANGE_BOUNDS)
            d["min_range_pips"], d["max_range_pips"] = rng
        else:
            from domain.search import RANGE_REL
            lo_hi = random.choice(RANGE_REL)
            base = [f for f in p.filters if f.feature != "feat_range_rel"]
            d["filters"] = tuple([FeatureFilter(feature="feat_range_rel", mode="only", min=lo_hi[0], max=lo_hi[1])] + base)

    return Genome(g.symbol, g.timing_key, Params(**d))


def crossover(a: Genome, b: Genome) -> Genome:
    if (a.symbol, a.timing_key) != (b.symbol, b.timing_key) or a.params.kind != b.params.kind:
        return random.choice([a, b])
    pa, pb = a.params, b.params
    d: dict = {}
    for k in pa.__dict__:
        if k == "filters":
            all_f = list(pa.filters) + list(pb.filters)
            seen: set[str] = set()
            mixed: list[FeatureFilter] = []
            random.shuffle(all_f)
            for f in all_f:
                if f.feature not in seen:
                    seen.add(f.feature)
                    mixed.append(f)
                    if len(mixed) >= 3:
                        break
            d["filters"] = tuple(mixed)
        else:
            d[k] = getattr(pa if random.random() < 0.5 else pb, k)
    if d.get("breakeven_at_r") and d["breakeven_at_r"] >= d["target_r"]:
        d["breakeven_at_r"] = None
    return Genome(a.symbol, a.timing_key, Params(**d))


# ── Fitness ───────────────────────────────────────────────

def fitness(stats: dict, n_filters: int) -> float:
    n = stats["n"]
    if n < 30 or stats["avg_r"] <= 0 or stats["t_stat"] is None:
        return float("-inf")
    t = stats["t_stat"]
    if n < 100:
        t *= n / 100
    if n_filters > 2:
        t -= 0.1 * (n_filters - 2)
    return t


# ── Beschreibung ──────────────────────────────────────────

def describe_genome(g: Genome) -> str:
    p = g.params
    unit = instrument(g.symbol).unit
    be = f", Einstand ab {p.breakeven_at_r:g} R" if p.breakeven_at_r else ""
    if p.kind == "bounce":
        return (f"Abpraller: Close innerhalb {p.zone_pips:g} {unit} der Spanngrenze → Gegenrichtung · "
                f"Stop {p.stop_buffer_pips:g} {unit} hinter dem Rand · Ziel {p.target_r:g} R{be}")
    if p.kind == "pullback":
        stop_l = "Mitte" if p.stop == "range_middle" else "Gegenseite"
        return (f"Rücksetzer: Ausbruch ≥ {p.breakout_pips:g} {unit}, dann Close ≤ {p.pullback_pips:g} {unit} "
                f"vom Rand → Trendrichtung · Stop {stop_l} · Ziel {p.target_r:g} R{be}")
    from domain.search import Tested, describe
    t = Tested(group="", symbol=g.symbol, preset=PRESETS[g.timing_key], params=p, dev={})
    return describe(t)


# ── Ergebnis ──────────────────────────────────────────────

@dataclass
class EvolveResult:
    generations: int
    population_size: int
    n_evaluated: int
    chance_t: float
    candidates: list[dict]
    history: list[dict]


# ── Hauptschleife ─────────────────────────────────────────

def evolve(
    grids: dict[tuple[str, str], DayGrid],
    generations: int = GENERATIONS,
    pop_size: int = POP_SIZE,
    cost_factor: float = 1.0,
    on_progress: Callable[[str, int, int, dict | None], None] | None = None,
) -> EvolveResult:
    costs = {k: cost_in_pips(k[0], g.range_high, cost_factor) for k, g in grids.items()}
    setups = {k: grid_setup(k[0], g) for k, g in grids.items()}
    fbanks = {k: build_filter_bank(g, period_mask(g, DEV)) for k, g in grids.items()}

    population = [random_genome(grids, fbanks, setups) for _ in range(pop_size)]
    n_evaluated = 0
    history: list[dict] = []
    best_ever: dict | None = None
    hall: list[tuple[Genome, float, dict]] = []

    def eval_one(g: Genome) -> tuple[float, dict]:
        nonlocal n_evaluated
        key = (g.symbol, g.timing_key)
        r = simulate(grids[key], g.params, costs[key], mask=period_mask(grids[key], DEV))
        s = summarize(r.r, grids[key].years)
        n_extra = len([f for f in g.params.filters if f.feature != "feat_range_rel"])
        n_evaluated += 1
        return fitness(s, n_extra), s

    for gen in range(generations):
        scored = [(g, *eval_one(g)) for g in population]
        scored.sort(key=lambda x: -x[1])

        for g, fit, stats in scored[:ELITE]:
            if fit > float("-inf"):
                hall.append((g, fit, stats))

        gb = scored[0]
        if gb[1] > float("-inf"):
            label = f"{gb[0].symbol} · {PRESETS[gb[0].timing_key].label} · {KIND_LABEL.get(gb[0].params.kind, gb[0].params.kind)}"
            info = {"t": round(gb[1], 2), "label": label, "avg_r": gb[2]["avg_r"], "n": gb[2]["n"]}
            if best_ever is None or gb[1] > best_ever["t"]:
                best_ever = info

        viable = [s[1] for s in scored if s[1] > float("-inf")]
        history.append({"generation": gen + 1,
                        "best_t": round(gb[1], 2) if gb[1] > float("-inf") else 0,
                        "avg_t": round(float(np.mean(viable)), 2) if viable else 0,
                        "viable": len(viable)})

        if on_progress:
            on_progress(f"Generation {gen + 1}/{generations}", gen + 1, generations, best_ever)

        if gen < generations - 1:
            nxt: list[Genome] = [g for g, _, _ in scored[:ELITE]]
            while len(nxt) < pop_size:
                ca = random.sample(scored, min(TOURNAMENT_SIZE, len(scored)))
                pa = max(ca, key=lambda x: x[1])[0]
                cb = random.sample(scored, min(TOURNAMENT_SIZE, len(scored)))
                pb_ = max(cb, key=lambda x: x[1])[0]
                child = crossover(pa, pb_)
                if random.random() < MUTATION_RATE:
                    child = mutate(child, fbanks, setups)
                nxt.append(child)
            n_fresh = max(1, pop_size // 10)
            for i in range(n_fresh):
                nxt[-(i + 1)] = random_genome(grids, fbanks, setups)
            population = nxt

    # Val-Prüfung der besten einzigartigen Kandidaten
    seen: set[tuple] = set()
    unique: list[tuple[Genome, float, dict]] = []
    hall.sort(key=lambda x: -x[1])
    for g, fit, dev in hall:
        sig = (g.symbol, g.timing_key, g.params.kind, dev["n"], round(dev["avg_r"], 3))
        if sig in seen:
            continue
        seen.add(sig)
        unique.append((g, fit, dev))
        if len(unique) >= TOP_VAL:
            break

    order = {"hält": 0, "schwach": 1, "zu wenig Prüfdaten": 2, "zerfällt": 3}
    candidates: list[dict] = []
    per_group: dict[str, int] = {}
    for i, (g, fit, dev) in enumerate(unique):
        key = (g.symbol, g.timing_key)
        grid = grids[key]
        val = summarize(simulate(grid, g.params, costs[key], mask=period_mask(grid, VAL)).r, grid.years)
        preset = PRESETS[g.timing_key]
        kind_l = KIND_LABEL.get(g.params.kind, g.params.kind)
        group = f"{g.symbol} · {g.timing_key} · {g.params.kind}"
        if per_group.get(group, 0) >= PER_GROUP:
            continue
        per_group[group] = per_group.get(group, 0) + 1

        extra = [f for f in g.params.filters if f.feature != "feat_range_rel"]
        candidates.append({
            "id": f"e{i}",
            "symbol": g.symbol,
            "symbol_label": instrument(g.symbol).label,
            "kind": g.params.kind,
            "kind_label": kind_l,
            "timing": {"key": g.timing_key, "label": preset.label,
                       "range": f"{preset.range_start}–{preset.range_end}",
                       "entry": f"{preset.entry_start}–{preset.entry_end}", "flat": preset.flat_at},
            "description": describe_genome(g),
            "filters": [f.model_dump() for f in extra],
            "dev": dev,
            "val": val,
            "verdict": verdict(val),
            "spec": {
                "name": f"{kind_l} {preset.label} ({g.symbol})",
                "risk": {"risk_per_trade_pct": 0.5, "daily_stop_pct": 1.5, "max_drawdown_pause_pct": 6, "max_trades_per_session": 1},
                "sessions": [{
                    "name": preset.label, "symbol": g.symbol, "timezone": "Europe/Berlin",
                    "range_start": preset.range_start, "range_end": preset.range_end,
                    "min_range_pips": g.params.min_range_pips, "max_range_pips": g.params.max_range_pips,
                    "entry_start": preset.entry_start, "entry_end": preset.entry_end, "flat_at": preset.flat_at,
                    "module": module_of(g.params),
                    "filters": [f.model_dump() for f in g.params.filters],
                }],
                "unsupported": [],
            },
        })

    candidates.sort(key=lambda c: (order[c["verdict"]], -(c["dev"].get("t_stat") or 0)))
    return EvolveResult(
        generations=generations, population_size=pop_size, n_evaluated=n_evaluated,
        chance_t=round(math.sqrt(2 * math.log(max(n_evaluated, 2))), 2),
        candidates=candidates, history=history,
    )


if __name__ == "__main__":
    import time as clock
    from domain.fastbacktest import build_grid
    from domain.search import timing
    from services.market_data import load_candles

    t0 = clock.time()
    grids = {}
    for sym in ("GBPUSD", "USDJPY"):
        candles = load_candles(sym, list(range(2009, 2026)))
        for tk in instrument(sym).timings:
            grids[(sym, tk)] = build_grid(candles, timing(PRESETS[tk], sym))
    print(f"Raster: {len(grids)} in {clock.time() - t0:.0f}s")

    t0 = clock.time()
    res = evolve(grids, generations=20, pop_size=100,
                 on_progress=lambda ph, d, tot, b: print(f"  {ph} – Bester: {b}"))
    print(f"\n{res.n_evaluated} Bewertungen in {clock.time() - t0:.0f}s · Zufalls-t ≈ {res.chance_t}")
    for c in res.candidates:
        d, v = c["dev"], c["val"]
        print(f"  {c['verdict']:>18} | {c['symbol']} {c['timing']['label']:<28} {c['kind_label']:<16} "
              f"dev Ø {d['avg_r']:+.3f} t {d['t_stat']} n {d['n']} | "
              f"val Ø {v['avg_r']:+.3f} t {v['t_stat']} n {v['n']} | {c['description'][:60]}")
