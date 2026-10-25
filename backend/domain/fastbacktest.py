"""Vektorisierter Backtest für die Strategie-Suche – gleiche Regeln wie `run_backtest`, nur ~100× schneller.

Idee: Pro Sitzungs-Zeitplan (Spanne, Einstiegsfenster, flat) werden die Kerzen EINMAL in ein Raster gelegt:
Zeilen = Handelstage, Spalten = 5-Minuten-Slots ab Einstiegsbeginn. Danach wird jede Parameter-Variante
für alle Tage gleichzeitig mit numpy gerechnet – geschleift wird nur über die ~30 Slots, nicht über Tage.

Muss Trade für Trade dasselbe liefern wie `domain/backtest.py` (geprüft im Testblock unten).
"""

from dataclasses import dataclass
from datetime import date, time

import numpy as np
import pandas as pd

from domain.features import day_features
from domain.ranges import PIP_SIZE, daily_ranges
from domain.strategy import FeatureFilter, SessionRule

SLOT = pd.Timedelta(minutes=5)


@dataclass(frozen=True)
class Timing:
    """Zeitplan einer Sitzung (Ortszeit) – alles, was das Raster bestimmt."""

    symbol: str
    timezone: str
    range_start: time
    range_end: time
    entry_start: time
    entry_end: time
    flat_at: time


@dataclass
class DayGrid:
    timing: Timing
    dates: np.ndarray  # (D,) datetime.date
    years: np.ndarray  # (D,) int
    range_high: np.ndarray  # (D,)
    range_low: np.ndarray  # (D,)
    width_pips: np.ndarray  # (D,)
    open: np.ndarray  # (D, K) – NaN, wo keine Kerze
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray
    n_entry: int  # Slots 0 … n_entry-1 liegen im Einstiegsfenster
    features: pd.DataFrame  # Merkmale je Tag (gleiche Reihenfolge wie dates, NaN wo nicht berechenbar)


@dataclass(frozen=True)
class Params:
    buffer_pips: float
    stop: str  # "range_middle" | "range_opposite" | "sweep_extreme" | "bounce_edge"
    max_stop_pips: float
    target_r: float
    breakeven_at_r: float | None
    min_range_pips: float
    max_range_pips: float
    filters: tuple[FeatureFilter, ...] = ()
    kind: str = "breakout"  # "breakout" | "sweep" | "bounce" | "pullback"
    sweep_pips: float = 0.0
    stop_buffer_pips: float = 0.0
    zone_pips: float = 0.0       # bounce: wie nah am Rand
    breakout_pips: float = 0.0   # pullback: bestätigter Ausbruch
    pullback_pips: float = 0.0   # pullback: Rücksetzer-Zone


def _minutes(t: time) -> int:
    return t.hour * 60 + t.minute


def build_grid(candles_utc: pd.DataFrame, timing: Timing) -> DayGrid:
    """Kerzen → Raster. Einmal pro Zeitplan, danach beliebig viele Varianten über `simulate`."""
    session = SessionRule(
        name="grid", symbol=timing.symbol, timezone=timing.timezone,
        range_start=timing.range_start, range_end=timing.range_end, min_range_pips=1, max_range_pips=10_000,
        entry_start=timing.entry_start, entry_end=timing.entry_end, flat_at=timing.flat_at,
        module={"buffer_pips": 0, "stop": "range_middle", "max_stop_pips": 1000, "target_r": 1},
    )
    local = candles_utc.tz_convert(timing.timezone)
    ranges = daily_ranges(local, session)  # wie run_backtest: jeder Tag mit Kerzen in der Spanne

    start_min, flat_min = _minutes(timing.entry_start), _minutes(timing.flat_at)
    k = (flat_min - start_min + 4) // 5
    window = local[(local.index.time >= timing.entry_start) & (local.index.time < timing.flat_at)]
    tod = window.index.hour * 60 + window.index.minute
    slot = ((tod - start_min) // 5).to_numpy()
    day_of = pd.Index(window.index.date)

    dates = np.array(ranges.index)
    row_of = {d: i for i, d in enumerate(dates)}
    rows = np.array([row_of.get(d, -1) for d in day_of])
    keep = rows >= 0
    grid = {c: np.full((len(dates), k), np.nan) for c in ("open", "high", "low", "close")}
    for c in grid:
        grid[c][rows[keep], slot[keep]] = window[c].to_numpy()[keep]

    feats = day_features(candles_utc, session).reindex(dates)
    return DayGrid(
        timing=timing,
        dates=dates,
        years=np.array([d.year for d in dates]),
        range_high=ranges["range_high"].to_numpy(),
        range_low=ranges["range_low"].to_numpy(),
        width_pips=ranges["width_pips"].to_numpy(),
        n_entry=(_minutes(timing.entry_end) - start_min + 4) // 5,
        features=feats,
        **grid,
    )


@dataclass
class FastResult:
    traded: np.ndarray  # (D,) bool – an diesem Tag gehandelt
    r: np.ndarray  # (D,) R nach Kosten, NaN wo nicht gehandelt
    direction: np.ndarray  # (D,) +1 long, −1 short, 0
    exit_reason: np.ndarray  # (D,) 0 = –, 1 = stop, 2 = target, 3 = breakeven, 4 = time
    stop_pips: np.ndarray


def simulate(g: DayGrid, p: Params, cost_pips: float = 1.0, mask: np.ndarray | None = None) -> FastResult:
    """Alle Tage gleichzeitig. `mask` = nur diese Tage betrachten (z. B. Entwicklungsjahre)."""
    pip = PIP_SIZE[g.timing.symbol]
    d = len(g.dates)
    ok = np.ones(d, bool) if mask is None else mask.copy()

    # 1. Spannen-Filter (gleiche Rundung wie daily_ranges)
    ok &= (g.width_pips >= p.min_range_pips) & (g.width_pips <= p.max_range_pips)

    # 1b. Filter-Bausteine – fehlende Merkmale blockieren (wie filter_reason)
    for f in p.filters:
        v = g.features[f.feature].to_numpy()
        inside = np.ones(d, bool)
        if f.min is not None:
            inside &= v >= f.min
        if f.max is not None:
            inside &= v <= f.max
        allowed = ~inside if f.mode == "skip" else inside
        ok &= allowed & ~np.isnan(v)

    c_entry = g.close[:, : g.n_entry]
    h_entry = g.high[:, : g.n_entry]
    l_entry = g.low[:, : g.n_entry]
    rows = np.arange(d)
    valid = ~np.isnan(c_entry)

    if p.kind == "bounce":
        # Mean Reversion: Close nahe am Spannenrand, aber NICHT darüber hinaus → Gegenrichtung
        zone = p.zone_pips * pip
        sbuf = p.stop_buffer_pips * pip
        near_high = valid & \
            (np.nan_to_num(c_entry, nan=-np.inf) >= (g.range_high - zone)[:, None]) & \
            (np.nan_to_num(c_entry, nan=np.inf) <= g.range_high[:, None])
        near_low = valid & \
            (np.nan_to_num(c_entry, nan=np.inf) <= (g.range_low + zone)[:, None]) & \
            (np.nan_to_num(c_entry, nan=-np.inf) >= g.range_low[:, None])
        signal = near_high | near_low
        has = signal.any(axis=1) & ok
        i0 = np.where(has, signal.argmax(axis=1), 0)
        is_long = near_low[rows, i0] & ~near_high[rows, i0]
        entry = g.close[rows, i0]
        stop = np.where(is_long, g.range_low - sbuf, g.range_high + sbuf)

    elif p.kind == "pullback":
        # Trendfortsetzung: bestätigter Ausbruch, dann Rücksetzer zur Spanngrenze
        bp = p.breakout_pips * pip
        pp = p.pullback_pips * pip
        broke_up = np.logical_or.accumulate(
            np.nan_to_num(c_entry, nan=-np.inf) > (g.range_high + bp)[:, None], axis=1)
        broke_down = np.logical_or.accumulate(
            np.nan_to_num(c_entry, nan=np.inf) < (g.range_low - bp)[:, None], axis=1)
        # Rücksetzer: Close innerhalb pullback_pips des Rands (NICHT die Ausbruchskerze selbst)
        just_broke_up = np.nan_to_num(c_entry, nan=-np.inf) > (g.range_high + bp)[:, None]
        just_broke_down = np.nan_to_num(c_entry, nan=np.inf) < (g.range_low - bp)[:, None]
        pb_long = broke_up & valid & ~just_broke_up & \
            (np.abs(np.nan_to_num(c_entry, nan=np.inf) - g.range_high[:, None]) <= pp)
        pb_short = broke_down & valid & ~just_broke_down & \
            (np.abs(np.nan_to_num(c_entry, nan=np.inf) - g.range_low[:, None]) <= pp)
        signal = pb_long | pb_short
        has = signal.any(axis=1) & ok
        i0 = np.where(has, signal.argmax(axis=1), 0)
        is_long = pb_long[rows, i0] & ~pb_short[rows, i0]
        entry = g.close[rows, i0]
        mid = (g.range_high + g.range_low) / 2
        if p.stop == "range_middle":
            stop = mid
        else:
            stop = np.where(is_long, g.range_low, g.range_high)

    elif p.kind == "sweep":
        # 2+3 (A2). Sweep über Hoch/unter Tief, dann Schluss zurück IN der Spanne → Gegenrichtung; Stop hinter dem Extrem
        h_e, l_e = h_entry, l_entry
        sweep, sbuf = p.sweep_pips * pip, p.stop_buffer_pips * pip
        swept_hi = np.logical_or.accumulate(np.nan_to_num(h_e, nan=-np.inf) >= (g.range_high + sweep)[:, None], axis=1)
        swept_lo = np.logical_or.accumulate(np.nan_to_num(l_e, nan=np.inf) <= (g.range_low - sweep)[:, None], axis=1)
        short_sig = swept_hi & valid & (np.nan_to_num(c_entry, nan=np.inf) < g.range_high[:, None])
        long_sig = swept_lo & valid & (np.nan_to_num(c_entry, nan=-np.inf) > g.range_low[:, None])
        signal = short_sig | long_sig
        has = signal.any(axis=1) & ok
        i0 = np.where(has, signal.argmax(axis=1), 0)
        is_long = long_sig[rows, i0] & ~short_sig[rows, i0]  # wie find_sweep_entry: Hoch zuerst
        entry = g.close[rows, i0]
        ext_hi = np.fmax.accumulate(h_e, axis=1)[rows, i0]  # fmax überspringt fehlende Kerzen (NaN)
        ext_lo = np.fmin.accumulate(l_e, axis=1)[rows, i0]
        stop = np.where(is_long, ext_lo - sbuf, ext_hi + sbuf)
    else:
        # 2. Ausbruch: erste Kerze im Einstiegsfenster, die jenseits von Hoch/Tief ± Puffer SCHLIESST
        buf = p.buffer_pips * pip
        up = np.nan_to_num(c_entry, nan=-np.inf) > (g.range_high + buf)[:, None]
        down = np.nan_to_num(c_entry, nan=np.inf) < (g.range_low - buf)[:, None]
        signal = up | down
        has = signal.any(axis=1) & ok
        i0 = np.where(has, signal.argmax(axis=1), 0)
        is_long = up[rows, i0]
        entry = g.close[rows, i0]

        # 3. Stop
        mid = (g.range_high + g.range_low) / 2
        if p.stop == "range_middle":
            stop = mid
        else:
            stop = np.where(is_long, g.range_low, g.range_high)

    # 3b. Max-Stop
    risk = np.abs(entry - stop)
    stop_pips = np.round(risk / pip, 1)
    has &= stop_pips <= p.max_stop_pips
    has &= risk > 0
    sign = np.where(is_long, 1.0, -1.0)
    target = entry + sign * p.target_r * risk

    # 4. Trade-Verwaltung: Slot für Slot, alle Tage gleichzeitig (Slots NACH der Einstiegskerze)
    k = g.close.shape[1]
    active = has.copy()
    exit_price = np.full(d, np.nan)
    reason = np.zeros(d, np.int8)
    cur_stop = stop.copy()
    moved = np.zeros(d, bool)
    last_close = np.full(d, np.nan)
    be = p.breakeven_at_r
    for j in range(k):
        o, h, l, c = g.open[:, j], g.high[:, j], g.low[:, j], g.close[:, j]
        live = active & (j > i0) & ~np.isnan(c)
        if not live.any():
            continue
        stop_code = np.where(moved, 3, 1)
        # Lücke über den Stop hinaus → zum Eröffnungskurs raus
        gap = live & np.where(is_long, o <= cur_stop, o >= cur_stop)
        exit_price[gap], reason[gap] = o[gap], stop_code[gap]
        live &= ~gap
        hit_stop = live & np.where(is_long, l <= cur_stop, h >= cur_stop)
        hit_target = live & ~hit_stop & np.where(is_long, h >= target, l <= target)
        exit_price[hit_stop], reason[hit_stop] = cur_stop[hit_stop], stop_code[hit_stop]
        exit_price[hit_target], reason[hit_target] = target[hit_target], 2
        still = live & ~hit_stop & ~hit_target
        last_close[still] = c[still]
        if be is not None:
            best = np.where(is_long, h - entry, entry - l)
            move = still & ~moved & (best >= be * risk)
            cur_stop[move] = entry[move]
            moved |= move
        active &= ~(gap | hit_stop | hit_target)

    # Zeitausstieg: letzte Kerze vor flat – ohne Kerze nach dem Einstieg zum Einstiegskurs
    timed = active
    exit_price[timed] = np.where(np.isnan(last_close[timed]), entry[timed], last_close[timed])
    reason[timed] = 4

    with np.errstate(divide="ignore", invalid="ignore"):
        r = np.where(has, sign * (exit_price - entry) / risk - cost_pips / stop_pips, np.nan)
    return FastResult(
        traded=has, r=np.round(r, 3), direction=np.where(has, sign, 0).astype(np.int8),
        exit_reason=np.where(has, reason, 0), stop_pips=np.where(has, stop_pips, np.nan),
    )


def summarize(r: np.ndarray, years: np.ndarray) -> dict:
    """Kennzahlen aus R-Werten (NaN = kein Trade)."""
    t = ~np.isnan(r)
    x = r[t]
    n = int(len(x))
    if n == 0:
        return {"n": 0, "avg_r": 0.0, "total_r": 0.0, "win_rate": 0.0, "t_stat": None, "max_dd_r": 0.0,
                "profit_factor": None, "years": {}}
    avg = float(x.mean())
    std = float(x.std(ddof=1)) if n > 1 else 0.0
    equity = np.cumsum(x)
    dd = float((np.maximum.accumulate(np.concatenate([[0.0], equity]))[1:] - equity).max())
    gains, losses = x[x > 0].sum(), -x[x < 0].sum()
    by_year = {int(y): round(float(r[t & (years == y)].sum()), 2) for y in np.unique(years[t])}
    return {
        "n": n,
        "avg_r": round(avg, 4),
        "total_r": round(float(x.sum()), 2),
        "win_rate": round(float((x > 0).mean()), 3),
        "t_stat": round(float(avg / (std / np.sqrt(n))), 2) if std > 0 else None,
        "max_dd_r": round(dd, 2),
        "profit_factor": round(float(gains / losses), 2) if losses > 0 else None,
        "years": by_year,
    }


def timing_of(session: SessionRule) -> Timing:
    return Timing(session.symbol, session.timezone, session.range_start, session.range_end,
                  session.entry_start, session.entry_end, session.flat_at)


def params_of(session: SessionRule) -> Params:
    m = session.module
    if m.type == "sweep":
        return Params(0, "sweep_extreme", m.max_stop_pips, m.target_r, m.breakeven_at_r, session.min_range_pips,
                      session.max_range_pips, tuple(session.filters), "sweep", m.sweep_pips, m.stop_buffer_pips)
    if m.type == "bounce":
        return Params(0, "bounce_edge", m.max_stop_pips, m.target_r, m.breakeven_at_r, session.min_range_pips,
                      session.max_range_pips, tuple(session.filters), "bounce",
                      zone_pips=m.zone_pips, stop_buffer_pips=m.stop_buffer_pips)
    if m.type == "pullback":
        return Params(0, m.stop, m.max_stop_pips, m.target_r, m.breakeven_at_r, session.min_range_pips,
                      session.max_range_pips, tuple(session.filters), "pullback",
                      breakout_pips=m.breakout_pips, pullback_pips=m.pullback_pips)
    return Params(m.buffer_pips, m.stop, m.max_stop_pips, m.target_r, m.breakeven_at_r,
                  session.min_range_pips, session.max_range_pips, tuple(session.filters))


if __name__ == "__main__":
    import itertools
    import time as clock

    from domain.backtest import run_backtest
    from domain.strategy import StrategySpec
    from services.market_data import load_candles

    candles = load_candles("GBPUSD", list(range(2015, 2026)))
    base = {
        "name": "Test", "risk": {"risk_per_trade_pct": 0.5, "daily_stop_pct": 1.5, "max_drawdown_pause_pct": 6, "max_trades_per_session": 1},
        "sessions": [{"name": "Morgen", "symbol": "GBPUSD", "range_start": "01:00", "range_end": "08:59",
                      "min_range_pips": 15, "max_range_pips": 60, "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
                      "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0}}],
    }
    variants = [
        {},
        {"module": {"buffer_pips": 0, "stop": "range_opposite", "max_stop_pips": 60, "target_r": 2.0, "breakeven_at_r": None}},
        {"module": {"buffer_pips": 5, "stop": "range_middle", "max_stop_pips": 25, "target_r": 1.0, "breakeven_at_r": 0.5}},
        {"filters": [{"feature": "feat_prev_trend", "mode": "skip", "max": -0.49}]},
        {"range_start": "00:00", "range_end": "07:59", "entry_start": "08:00", "entry_end": "09:30", "flat_at": "11:00"},
        {"range_start": "09:00", "range_end": "15:29", "entry_start": "15:30", "entry_end": "17:00", "flat_at": "18:00",
         "min_range_pips": 20, "max_range_pips": 120},
        # A2 Sweep-Umkehr
        {"module": {"type": "sweep", "sweep_pips": 3, "stop_buffer_pips": 2, "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0}},
        {"module": {"type": "sweep", "sweep_pips": 1, "stop_buffer_pips": 0, "max_stop_pips": 60, "target_r": 3.0, "breakeven_at_r": None}},
        {"module": {"type": "sweep", "sweep_pips": 5, "stop_buffer_pips": 3, "max_stop_pips": 20, "target_r": 1.0, "breakeven_at_r": 0.5},
         "filters": [{"feature": "feat_prev_trend", "mode": "skip", "max": -0.49}]},
        {"module": {"type": "sweep", "sweep_pips": 3, "stop_buffer_pips": 1, "max_stop_pips": 40, "target_r": 2.0, "breakeven_at_r": None},
         "range_start": "09:00", "range_end": "15:29", "entry_start": "15:30", "entry_end": "17:00", "flat_at": "18:00",
         "min_range_pips": 20, "max_range_pips": 120},
    ]
    start = date(2016, 1, 1)
    for v in variants:
        s = {**base["sessions"][0], **v}
        spec = StrategySpec.model_validate({**base, "sessions": [s]})
        session = spec.sessions[0]
        t0 = clock.time()
        slow = run_backtest({"GBPUSD": candles}, spec, 1.0, start=start)
        t_slow = clock.time() - t0
        g = build_grid(candles, timing_of(session))
        t0 = clock.time()
        fast = simulate(g, params_of(session), 1.0, mask=np.array([d >= start for d in g.dates]))
        t_fast = clock.time() - t0
        fast_by_day = {g.dates[i]: fast.r[i] for i in np.flatnonzero(fast.traded)}
        slow_by_day = {t.date: t.r_multiple for t in slow.trades}
        same_days = set(fast_by_day) == set(slow_by_day)
        max_diff = max((abs(fast_by_day[d] - slow_by_day[d]) for d in slow_by_day if d in fast_by_day), default=0)
        print(f"{'✓' if same_days and max_diff < 0.002 else '✗'} {len(slow_by_day)} vs {len(fast_by_day)} Trades, "
              f"max. Abweichung {max_diff:.4f} R · langsam {t_slow:.2f}s, schnell {t_fast * 1000:.0f} ms · {v or 'Basis'}")
        if not same_days:
            print("   nur langsam:", sorted(set(slow_by_day) - set(fast_by_day))[:5], "nur schnell:", sorted(set(fast_by_day) - set(slow_by_day))[:5])
