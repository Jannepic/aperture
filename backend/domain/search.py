"""Strategie-Suche: probiert tausende Varianten (A1 Ausbruch + A2 Sweep-Umkehr) auf den Kursen und behält, was robust aussieht.

Ablauf
1. Basis-Varianten: Märkte × Zeitpläne × Parameter-Raster → nur auf den Entwicklungsjahren (dev) bewerten
2. Filter: die besten Basis-Varianten mit je einem Filter aus den 14 Merkmalen kombinieren (Grenzen aus dev)
3. Prüfung: NUR die besten Kandidaten (nach dev ausgewählt) auf den Prüfjahren (val) rechnen
4. Endtest (holdout) passiert nie hier – erst einzeln auf Klick (`evaluate`)

Bewertung auf dev: t-Wert des Ø R (= Ø R / Unsicherheit), nur mit genug Trades und Ø R > 0.
Wer N Varianten testet, findet zufällig einen besten t-Wert von etwa √(2·ln N) – das steht im Ergebnis mit dabei.
"""

import itertools
import math
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import time

import numpy as np

from domain.fastbacktest import DayGrid, Params, Timing, simulate, summarize
from domain.features import PERIODS
from domain.instruments import cost_in_pips, instrument
from domain.strategy import FeatureFilter

MIN_TRADES_DEV = 150  # ~15 Trades pro Jahr auf 10 Entwicklungsjahren
TOP_BASE = 30  # so viele Basis-Varianten bekommen Filter-Kombinationen
TOP_VAL = 40  # so viele Kandidaten werden auf den Prüfjahren gerechnet
SHOW = 12  # so viele zeigt das Ergebnis (verschiedene Märkte/Zeitpläne bevorzugt)
PER_GROUP = 2  # höchstens so viele je Markt + Zeitplan im Ergebnis
PER_GROUP_VAL = 4  # … und in der Prüfung (sonst prüfen wir 40 fast gleiche Varianten)

DEV, VAL, HOLDOUT = (next((s, e) for s, e, n in PERIODS if n == name) for name in ("dev", "val", "holdout"))


@dataclass(frozen=True)
class TimingPreset:
    key: str
    label: str
    range_start: str
    range_end: str
    entry_start: str
    entry_end: str
    flat_at: str


# Zeitpläne in deutscher Zeit – Spanne vor einer Börsen-/Sitzungseröffnung, Einstieg danach
TIMINGS = [
    TimingPreset("tokyo", "Nacht → Tokio", "00:00", "01:29", "01:30", "03:00", "05:00"),
    TimingPreset("frankfurt", "Nacht → Frankfurt/London", "00:00", "07:59", "08:00", "09:30", "11:00"),
    TimingPreset("asia_london", "Asien → London-Vormittag", "01:00", "08:59", "09:00", "10:30", "11:30"),
    TimingPreset("london_noon", "London-Vormittag → Mittag", "08:00", "11:59", "12:00", "13:30", "15:00"),
    TimingPreset("ny_open", "Europa → New-York-Öffnung", "09:00", "15:29", "15:30", "17:00", "18:00"),
    TimingPreset("evening", "Nachmittag → Abend", "15:00", "17:59", "18:00", "19:30", "22:00"),
    # für Indizes/Metalle: echte Börseneröffnungen
    TimingPreset("dax_open", "Vorbörse → DAX-Eröffnung", "08:00", "08:59", "09:00", "10:30", "12:00"),
    TimingPreset("us_orb", "US-Eröffnung: erste 30 Min → Ausbruch", "15:30", "15:59", "16:00", "17:30", "21:45"),
    TimingPreset("us_power", "US-Handelstag → letzte Stunde", "15:30", "19:59", "20:00", "21:00", "21:55"),
]
PRESETS = {p.key: p for p in TIMINGS}

GRID = {
    "buffer_pips": [0, 2, 5],
    "stop": ["range_middle", "range_opposite"],
    "target_r": [1.0, 1.5, 2.0, 3.0],
    "breakeven_at_r": [None, 1.0],
    "max_stop_pips": [20, 35, 60],
    "range": [(10, 40), (15, 60), (20, 90), (30, 150)],
}


def timing(preset: TimingPreset, symbol: str) -> Timing:
    t = lambda s: time.fromisoformat(s)  # noqa: E731
    return Timing(symbol, "Europe/Berlin", t(preset.range_start), t(preset.range_end),
                  t(preset.entry_start), t(preset.entry_end), t(preset.flat_at))


# A2 Sweep-Umkehr: wie weit über Hoch/unter Tief, wie viel Puffer hinter dem Extrem
SWEEP_GRID = {
    "sweep_pips": [1, 3, 5],
    "stop_buffer_pips": [1, 3],
    "target_r": [1.0, 1.5, 2.0, 3.0],
    "breakeven_at_r": [None, 1.0],
    "max_stop_pips": [20, 35, 60],
    "range": GRID["range"],
}

KIND_LABEL = {"breakout": "A1 Ausbruch", "sweep": "A2 Sweep-Umkehr", "bounce": "Abpraller", "pullback": "Rücksetzer"}

BOUNCE_GRID = {
    "zone_pips": [2, 5, 10, 15],
    "stop_buffer_pips": [1, 3, 5],
    "target_r": [1.0, 1.5, 2.0, 3.0],
    "breakeven_at_r": [None, 1.0],
    "max_stop_pips": [20, 35, 60],
    "range": GRID["range"],
}

PULLBACK_GRID = {
    "breakout_pips": [1, 3, 5, 8],
    "pullback_pips": [2, 5, 10],
    "stop": ["range_middle", "range_opposite"],
    "target_r": [1.0, 1.5, 2.0, 3.0],
    "breakeven_at_r": [None, 1.0],
    "max_stop_pips": [20, 35, 60],
    "range": GRID["range"],
}

# Für Nicht-Devisen: Spanne als Anteil der Ø Tagesspanne (Indizes haben sich im Preis vervielfacht –
# feste Punkte würden 2011 und 2024 ganz andere Tage auswählen)
RANGE_REL = [(0.05, 0.25), (0.1, 0.4), (0.15, 0.6), (0.3, 1.2)]
OPEN_MIN, OPEN_MAX = 0.1, 1_000_000  # "keine feste Grenze" in Einheiten, wenn relativ gefiltert wird


def _nice(x: float) -> float:
    return float(f"{x:.3g}")


def base_params(kinds: tuple[str, ...] = ("breakout", "sweep", "bounce", "pullback"), scale: float = 1.0, relative: bool = False) -> list[Params]:
    """Parameter-Raster. `scale` passt Pip-Werte an die Größe des Marktes an (Devisen: 1),
    `relative` ersetzt die Spannen-Grenzen in Einheiten durch einen Filter "Spanne relativ zur Tagesspanne"."""
    def rng(lo_hi_abs, i):
        if not relative:
            return lo_hi_abs[0], lo_hi_abs[1], ()
        lo, hi = RANGE_REL[i]
        return OPEN_MIN, OPEN_MAX, (FeatureFilter(feature="feat_range_rel", mode="only", min=lo, max=hi),)

    s = lambda v: _nice(v * scale)  # noqa: E731
    max_stops = [OPEN_MAX / scale] if relative else GRID["max_stop_pips"]
    out = []
    if "breakout" in kinds:
        values = [GRID["buffer_pips"], GRID["stop"], GRID["target_r"], GRID["breakeven_at_r"], max_stops]
        for buf, stop, tr, be, ms, i in itertools.product(*values, range(len(GRID["range"]))):
            lo, hi, f = rng(GRID["range"][i], i)
            out.append(Params(s(buf), stop, s(ms), tr, be, lo, hi, f))
    if "sweep" in kinds:
        values = [SWEEP_GRID["sweep_pips"], SWEEP_GRID["stop_buffer_pips"], SWEEP_GRID["target_r"], SWEEP_GRID["breakeven_at_r"], max_stops]
        for sw, sb, tr, be, ms, i in itertools.product(*values, range(len(GRID["range"]))):
            lo, hi, f = rng(GRID["range"][i], i)
            out.append(Params(0, "sweep_extreme", s(ms), tr, be, lo, hi, f, "sweep", s(sw), s(sb)))
    if "bounce" in kinds:
        values = [BOUNCE_GRID["zone_pips"], BOUNCE_GRID["stop_buffer_pips"], BOUNCE_GRID["target_r"], BOUNCE_GRID["breakeven_at_r"], max_stops]
        for zp, sb, tr, be, ms, i in itertools.product(*values, range(len(BOUNCE_GRID["range"]))):
            lo, hi, f = rng(BOUNCE_GRID["range"][i], i)
            out.append(Params(0, "bounce_edge", s(ms), tr, be, lo, hi, f, "bounce", zone_pips=s(zp), stop_buffer_pips=s(sb)))
    if "pullback" in kinds:
        values = [PULLBACK_GRID["breakout_pips"], PULLBACK_GRID["pullback_pips"], PULLBACK_GRID["stop"], PULLBACK_GRID["target_r"], PULLBACK_GRID["breakeven_at_r"], max_stops]
        for bp, pp, stop, tr, be, ms, i in itertools.product(*values, range(len(PULLBACK_GRID["range"]))):
            lo, hi, f = rng(PULLBACK_GRID["range"][i], i)
            out.append(Params(0, stop, s(ms), tr, be, lo, hi, f, "pullback", breakout_pips=s(bp), pullback_pips=s(pp)))
    return out


def grid_setup(symbol: str, g: DayGrid) -> tuple[float, bool]:
    """(scale, relative) je Markt: Devisen wie bisher, sonst skaliert nach Ø Tagesspanne der Entwicklungsjahre."""
    if instrument(symbol).kind == "fx":
        return 1.0, False
    adr = np.nanmedian(g.features["feat_adr14_pips"].to_numpy()[period_mask(g, DEV)])
    return _nice(adr / 100), True


def candidate_filters(g: DayGrid, dev_mask: np.ndarray) -> list[FeatureFilter]:
    """Je Merkmal ein paar Filter mit Grenzen aus den ENTWICKLUNGSjahren (nie aus val/holdout)."""
    out: list[FeatureFilter] = []
    for feature in g.features.columns:
        v = g.features[feature].to_numpy()[dev_mask]
        v = v[~np.isnan(v)]
        if len(v) < 100:
            continue
        if feature == "feat_weekday":
            out += [FeatureFilter(feature=feature, mode="skip", min=d, max=d) for d in range(5)]
            continue
        if feature == "feat_month":
            continue  # 12 Einzelmonate wären zu viele Zufallschancen
        q20, q50, q80 = (round(float(x), 3) for x in np.quantile(v, [0.2, 0.5, 0.8]))
        out += [
            FeatureFilter(feature=feature, mode="skip", max=q20),
            FeatureFilter(feature=feature, mode="skip", min=q80),
            FeatureFilter(feature=feature, mode="only", max=q50),
            FeatureFilter(feature=feature, mode="only", min=q50),
        ]
    return out


@dataclass
class Tested:
    group: str  # "GBPUSD · asia_london"
    symbol: str
    preset: TimingPreset
    params: Params
    dev: dict
    val: dict | None = None
    score: float = float("-inf")
    range_rel: tuple[float, float] | None = None  # relative Spannen-Grenzen (Teil der Basis, kein Zusatz-Filter)


@dataclass
class SearchResult:
    n_tested: int
    chance_t: float  # bester t-Wert, den man bei so vielen Versuchen rein zufällig erwarten würde
    candidates: list[dict]
    points: list[list[float]] = field(default_factory=list)  # [Trades, t dev] je Variante (für die Grafik)


def _score(s: dict) -> float:
    if s["n"] < MIN_TRADES_DEV or s["t_stat"] is None or s["avg_r"] <= 0:
        return float("-inf")
    return s["t_stat"]


def verdict(val: dict | None) -> str:
    if not val or val["n"] < 30:
        return "zu wenig Prüfdaten"
    if val["avg_r"] > 0 and (val["t_stat"] or 0) >= 1:
        return "hält"
    if val["avg_r"] > 0:
        return "schwach"
    return "zerfällt"


def describe(t: Tested) -> str:
    p = t.params
    unit = instrument(t.symbol).unit
    be = f", Einstand ab {p.breakeven_at_r:g} R" if p.breakeven_at_r else ""
    if t.range_rel:
        span = f"Spanne {t.range_rel[0] * 100:g}–{t.range_rel[1] * 100:g} % der Tagesspanne"
    else:
        span = f"Spanne {p.min_range_pips:g}–{p.max_range_pips:g} {unit}"
    rest = f"Ziel {p.target_r:g} R{be} · {span}"
    cap = "" if p.max_stop_pips >= OPEN_MAX else f" (max. {p.max_stop_pips:g})"
    if p.kind == "sweep":
        return (f"Sweep ≥ {p.sweep_pips:g} {unit} über Hoch/unter Tief, Schluss zurück in der Spanne → Gegenrichtung · "
                f"Stop {p.stop_buffer_pips:g} {unit} hinter dem Extrem{cap} · {rest}")
    if p.kind == "bounce":
        return (f"Abpraller: Close ≤ {p.zone_pips:g} {unit} vom Rand, kein Ausbruch → Einstieg in Gegenrichtung · "
                f"Stop {p.stop_buffer_pips:g} {unit} hinter dem Rand{cap} · {rest}")
    if p.kind == "pullback":
        stop = "Mitte" if p.stop == "range_middle" else "Gegenseite"
        return (f"Rücksetzer: Ausbruch ≥ {p.breakout_pips:g} {unit}, dann Close ≤ {p.pullback_pips:g} {unit} vom Rand → Einstieg in Ausbruchrichtung · "
                f"Stop {stop}{cap} · {rest}")
    stop = "Mitte" if p.stop == "range_middle" else "Gegenseite"
    return f"Ausbruch {p.buffer_pips:g} {unit} Puffer · Stop {stop}{cap} · {rest}"


def extra_filters(t: Tested) -> list[FeatureFilter]:
    """Filter OHNE den relativen Spannen-Filter der Basis (der steht schon in der Beschreibung)."""
    return [f for f in t.params.filters
            if not (t.range_rel and f.feature == "feat_range_rel" and (f.min, f.max) == t.range_rel)]


def module_of(p: Params) -> dict:
    base = {"max_stop_pips": p.max_stop_pips, "target_r": p.target_r, "breakeven_at_r": p.breakeven_at_r}
    if p.kind == "sweep":
        return {"type": "sweep", "sweep_pips": p.sweep_pips, "stop_buffer_pips": p.stop_buffer_pips, **base}
    if p.kind == "bounce":
        return {"type": "bounce", "zone_pips": p.zone_pips, "stop_buffer_pips": p.stop_buffer_pips, **base}
    if p.kind == "pullback":
        return {"type": "pullback", "breakout_pips": p.breakout_pips, "pullback_pips": p.pullback_pips,
                "stop": p.stop, **base}
    return {"type": "breakout", "buffer_pips": p.buffer_pips, "stop": p.stop, **base}


def to_spec(t: Tested, name: str) -> dict:
    """Kandidat → StrategySpec-JSON (Risiko-Limits wie die Referenz-Strategie)."""
    p, pr = t.params, t.preset
    return {
        "name": name,
        "risk": {"risk_per_trade_pct": 0.5, "daily_stop_pct": 1.5, "max_drawdown_pause_pct": 6, "max_trades_per_session": 1},
        "sessions": [{
            "name": pr.label, "symbol": t.symbol, "timezone": "Europe/Berlin",
            "range_start": pr.range_start, "range_end": pr.range_end,
            "min_range_pips": p.min_range_pips, "max_range_pips": p.max_range_pips,
            "entry_start": pr.entry_start, "entry_end": pr.entry_end, "flat_at": pr.flat_at,
            "module": module_of(p),
            "filters": [f.model_dump() for f in p.filters],
        }],
        "unsupported": [],
    }


def period_mask(g: DayGrid, period: tuple[int, int]) -> np.ndarray:
    return (g.years >= period[0]) & (g.years <= period[1])


def run_search(
    grids: dict[tuple[str, str], DayGrid],
    cost_factor: float = 1.0,
    on_progress: Callable[[str, int, int, list[list[float]], dict | None], None] | None = None,
) -> SearchResult:
    """`grids`: {(symbol, preset_key): DayGrid}. `on_progress(phase, done, total, neue Punkte, bester bisher)`."""
    presets = PRESETS
    # Kosten je Tag (Indizes/Metalle: abhängig vom Kurs) – Kurs-Näherung: Hoch der Spanne
    costs = {k: cost_in_pips(k[0], g.range_high, cost_factor) for k, g in grids.items()}
    setups = {k: grid_setup(k[0], g) for k, g in grids.items()}
    params_by_grid = {k: base_params(scale=sc, relative=rel) for k, (sc, rel) in setups.items()}
    tested: list[Tested] = []
    points: list[list[float]] = []
    best: dict | None = None
    total = sum(len(p) for p in params_by_grid.values())
    done = 0

    def report(phase: str, new_points: list[list[float]], total_now: int):
        if on_progress:
            on_progress(phase, done, total_now, new_points, best)

    # 1. Basis-Varianten auf den Entwicklungsjahren
    for (symbol, key), g in grids.items():
        dev = period_mask(g, DEV)
        new = []
        for p in params_by_grid[(symbol, key)]:
            s = summarize(simulate(g, p, costs[(symbol, key)], mask=dev).r, g.years)
            rel = (p.filters[0].min, p.filters[0].max) if setups[(symbol, key)][1] else None
            t = Tested(f"{symbol} · {key} · {p.kind}", symbol, presets[key], p, s, score=_score(s), range_rel=rel)
            tested.append(t)
            if s["t_stat"] is not None and s["n"] >= 30:
                new.append([s["n"], s["t_stat"]])
            if t.score > float("-inf") and (best is None or t.score > best["t"]):
                best = {"t": t.score, "label": f"{symbol} · {presets[key].label} · {KIND_LABEL[p.kind]}", "avg_r": s["avg_r"], "n": s["n"]}
            done += 1
        points += new
        report("Basis-Varianten testen", new, total)

    # 2. Filter auf die besten Basis-Varianten
    base_best = sorted((t for t in tested if t.score > float("-inf")), key=lambda t: -t.score)[:TOP_BASE]
    filters_by_grid = {k: candidate_filters(g, period_mask(g, DEV)) for k, g in grids.items()}
    total2 = total + sum(len(filters_by_grid[(t.symbol, t.preset.key)]) for t in base_best)
    for t in base_best:
        key = (t.symbol, t.preset.key)
        g = grids[key]
        dev = period_mask(g, DEV)
        new = []
        for f in filters_by_grid[key]:
            p = Params(**{**t.params.__dict__, "filters": (*t.params.filters, f)})  # Basis-Filter behalten
            s = summarize(simulate(g, p, costs[key], mask=dev).r, g.years)
            nt = Tested(t.group, t.symbol, t.preset, p, s, score=_score(s), range_rel=t.range_rel)
            tested.append(nt)
            if s["t_stat"] is not None and s["n"] >= 30:
                new.append([s["n"], s["t_stat"]])
            if nt.score > float("-inf") and nt.score > best["t"]:
                best = {"t": nt.score, "label": f"{t.symbol} · {t.preset.label} · {KIND_LABEL[p.kind]} + Filter", "avg_r": s["avg_r"], "n": s["n"]}
            done += 1
        points += new
        report("Filter kombinieren", new, total2)

    # 3. Prüfung: nur die nach dev besten Kandidaten auf val – verteilt auf Märkte/Zeitpläne
    ranked, per_group_val, seen = [], {}, set()
    for t in sorted((t for t in tested if t.score > float("-inf")), key=lambda t: -t.score):
        same = (t.group, t.dev["n"], t.dev["avg_r"])  # gleiche Trades → gleiche Variante (z. B. Einstand bei Ziel 1 R)
        if per_group_val.get(t.group, 0) >= PER_GROUP_VAL or same in seen:
            continue
        seen.add(same)
        per_group_val[t.group] = per_group_val.get(t.group, 0) + 1
        ranked.append(t)
        if len(ranked) == TOP_VAL:
            break
    for t in ranked:
        g = grids[(t.symbol, t.preset.key)]
        t.val = summarize(simulate(g, t.params, costs[(t.symbol, t.preset.key)], mask=period_mask(g, VAL)).r, g.years)
    report("Prüfung 2020–2022", [], total2)

    # Vielfalt: höchstens PER_GROUP je Markt + Zeitplan; robuste zuerst, dann nach dev-t
    order = {"hält": 0, "schwach": 1, "zu wenig Prüfdaten": 2, "zerfällt": 3}
    ranked.sort(key=lambda t: (order[verdict(t.val)], -t.score))
    shown, per_group = [], {}
    for t in ranked:
        if per_group.get(t.group, 0) >= PER_GROUP:
            continue
        per_group[t.group] = per_group.get(t.group, 0) + 1
        shown.append(t)
        if len(shown) == SHOW:
            break

    n = len(tested)
    candidates = []
    for i, t in enumerate(shown):
        extra = extra_filters(t)
        name = f"Suche: {instrument(t.symbol).label} {t.preset.label} · {KIND_LABEL[t.params.kind]}" + (" + Filter" if extra else "")
        candidates.append({
            "id": f"c{i}",
            "symbol": t.symbol,
            "symbol_label": instrument(t.symbol).label,
            "kind": t.params.kind,
            "kind_label": KIND_LABEL[t.params.kind],
            "timing": {"key": t.preset.key, "label": t.preset.label, "range": f"{t.preset.range_start}–{t.preset.range_end}",
                       "entry": f"{t.preset.entry_start}–{t.preset.entry_end}", "flat": t.preset.flat_at},
            "description": describe(t),
            "filters": [f.model_dump() for f in extra],
            "dev": t.dev,
            "val": t.val,
            "verdict": verdict(t.val),
            "spec": to_spec(t, name),
            "_key": [t.symbol, t.preset.key],
        })
    return SearchResult(n_tested=n, chance_t=round(math.sqrt(2 * math.log(max(n, 2))), 2), candidates=candidates, points=points)


def evaluate(g: DayGrid, spec_session: dict, period: tuple[int, int], cost_factor: float = 1.0) -> dict:
    """Einen gespeicherten Kandidaten auf einem Zeitraum rechnen (Endtest)."""
    from domain.fastbacktest import params_of
    from domain.strategy import SessionRule

    p = params_of(SessionRule.model_validate(spec_session))
    cost = cost_in_pips(g.timing.symbol, g.range_high, cost_factor)
    return summarize(simulate(g, p, cost, mask=period_mask(g, period)).r, g.years)


if __name__ == "__main__":
    import time as clock

    from domain.fastbacktest import build_grid
    from services.market_data import load_candles

    t0 = clock.time()
    import sys

    grids = {}
    for symbol in sys.argv[1:] or ("GBPUSD", "USDJPY"):
        candles = load_candles(symbol, list(range(2009, 2026)))
        for key in instrument(symbol).timings:
            grids[(symbol, key)] = build_grid(candles, timing(PRESETS[key], symbol))
    print(f"Raster gebaut: {len(grids)} in {clock.time() - t0:.0f}s")

    t0 = clock.time()
    res = run_search(grids, 1.0, on_progress=lambda ph, d, tot, pts, b: None)
    print(f"{res.n_tested} Varianten in {clock.time() - t0:.0f}s · Zufalls-t ≈ {res.chance_t}")
    for c in res.candidates:
        d, v = c["dev"], c["val"]
        print(f"{c['verdict']:>18} | {c['symbol']} {c['timing']['label']:<28} dev Ø {d['avg_r']:+.3f} t {d['t_stat']} n {d['n']} | "
              f"val Ø {v['avg_r']:+.3f} t {v['t_stat']} n {v['n']} | {c['description']} {c['filters'] and c['filters'][0]}")
