from datetime import date, datetime, time
from typing import Literal, NamedTuple

import pandas as pd
from pydantic import BaseModel

from domain.features import day_features, filter_reason
from domain.instruments import cost_in_pips
from domain.ranges import PIP_SIZE, daily_ranges
from domain.strategy import SessionRule, StrategySpec

Direction = Literal["long", "short"]
ExitReason = Literal["stop", "target", "breakeven", "time"]
SkipReason = Literal["range_too_narrow", "range_too_wide", "filtered", "no_breakout", "stop_too_wide"]


class Trade(BaseModel):
    date: date
    session: str
    symbol: str
    direction: Direction
    entry_time: datetime
    entry_price: float
    stop_price: float
    target_price: float
    stop_pips: float 
    exit_time: datetime
    exit_price: float
    exit_reason: ExitReason
    r_multiple: float 


class SkippedDay(BaseModel):
    date: date
    session: str
    reason: SkipReason
    detail: str | None = None 


class BacktestResult(BaseModel):
    trades: list[Trade]
    skipped: list[SkippedDay]
    n_trades: int
    win_rate: float  # Anteil der Trades mit Ergebnis > 0
    avg_r: float  # durchschnittliches Ergebnis pro Trade
    total_r: float  # Summe aller Ergebnisse
    profit_factor: float | None  # Summe Gewinne / Summe Verluste (None, wenn es keine Verluste gab)
    max_drawdown_r: float  # größter Rückgang vom bisherigen Höchststand, in R
    skip_reasons: dict[str, int]  # z. B. {"no_breakout": 40, "range_too_wide": 25}

    @classmethod
    def from_trades(cls, trades: list[Trade], skipped: list[SkippedDay]) -> "BacktestResult":
        r = [t.r_multiple for t in trades]
        wins = sum(x for x in r if x > 0)
        losses = -sum(x for x in r if x < 0)

        # Max. Drawdown: Kurve der aufsummierten R, jeweils Abstand zum bisherigen Höchststand
        equity, peak, max_dd = 0.0, 0.0, 0.0
        for x in r:
            equity += x
            peak = max(peak, equity)
            max_dd = max(max_dd, peak - equity)
            
        skip_reasons: dict[str, int] = {}
        for s in skipped:
            skip_reasons[s.reason] = skip_reasons.get(s.reason, 0) + 1

        return cls(
            trades=trades,
            skipped=skipped,
            n_trades=len(r),
            win_rate=round(sum(1 for x in r if x > 0) / len(r), 3) if r else 0.0,
            avg_r=round(sum(r) / len(r), 3) if r else 0.0,
            total_r=round(sum(r), 2),
            profit_factor=round(wins / losses, 2) if losses > 0 else None,
            max_drawdown_r=round(max_dd, 2),
            skip_reasons=skip_reasons,
        )


class Entry(NamedTuple):
    direction: Direction
    time: pd.Timestamp
    price: float


def find_entry(
    day: pd.DataFrame,
    range_high: float,
    range_low: float,
    session: SessionRule,
    pip: float,
) -> Entry | None:
    window = day.between_time(session.entry_start, session.entry_end, inclusive="left")
    buffer = session.module.buffer_pips * pip
    candle_length = day.index.to_series().diff().min() 

    for start, candle in window.iterrows():
        close_time = start + candle_length 
        if candle["close"] > range_high + buffer:
            return Entry("long", close_time, float(candle["close"]))
        if candle["close"] < range_low - buffer:
            return Entry("short", close_time, float(candle["close"]))
    return None


def find_sweep_entry(
    day: pd.DataFrame,
    range_high: float,
    range_low: float,
    session: SessionRule,
    pip: float,
) -> tuple[Entry, float] | None:
    """A2: erste Kerze im Einstiegsfenster, die nach einem Sweep über Hoch (unter Tief) wieder IN der Spanne schließt.
    Gibt (Einstieg, Stop) zurück. Sweep über Hoch → Short, Sweep unter Tief → Long; bei beidem zählt zuerst das Hoch."""
    m = session.module
    window = day.between_time(session.entry_start, session.entry_end, inclusive="left")
    candle_length = day.index.to_series().diff().min()
    swept_high = swept_low = False
    extreme_high, extreme_low = float("-inf"), float("inf")
    for start, c in window.iterrows():
        extreme_high, extreme_low = max(extreme_high, c["high"]), min(extreme_low, c["low"])
        swept_high |= c["high"] >= range_high + m.sweep_pips * pip
        swept_low |= c["low"] <= range_low - m.sweep_pips * pip
        if swept_high and c["close"] < range_high:
            return Entry("short", start + candle_length, float(c["close"])), extreme_high + m.stop_buffer_pips * pip
        if swept_low and c["close"] > range_low:
            return Entry("long", start + candle_length, float(c["close"])), extreme_low - m.stop_buffer_pips * pip
    return None


def entry_and_stop(day: pd.DataFrame, row, session: SessionRule, pip: float) -> tuple[Entry, float] | None:
    """Einstieg + Stop je nach Baustein – benutzt von Backtest, Signalen (Replay/Live) und Live-Ansicht."""
    module = session.module
    if module.type == "sweep":
        return find_sweep_entry(day, row.range_high, row.range_low, session, pip)
    entry = find_entry(day, row.range_high, row.range_low, session, pip)
    if entry is None:
        return None
    if module.stop == "range_middle":
        return entry, float(row.range_mid)
    # "range_opposite": Long → Stop am Tief, Short → Stop am Hoch
    return entry, float(row.range_low if entry.direction == "long" else row.range_high)


class Exit(NamedTuple):
    time: pd.Timestamp
    price: float
    reason: ExitReason


def manage_trade(
    day: pd.DataFrame,
    entry: Entry,
    stop: float,
    target: float,
    breakeven_at_r: float | None,
    flat_at: time,
) -> Exit:
    is_long = entry.direction == "long"
    risk = abs(entry.price - stop) 
    current_stop = stop
    stop_moved = False
    candle_length = day.index.to_series().diff().min()
    after_entry = day[(day.index >= entry.time) & (day.index.time < flat_at)]

    for start, c in after_entry.iterrows():
        stop_reason: ExitReason = "breakeven" if stop_moved else "stop"

        if is_long:
            if c["open"] <= current_stop:  # Lücke unter den Stop
                return Exit(start, float(c["open"]), stop_reason)
            hit_stop = c["low"] <= current_stop
            hit_target = c["high"] >= target
        else:
            if c["open"] >= current_stop:  # Lücke über den Stop
                return Exit(start, float(c["open"]), stop_reason)
            hit_stop = c["high"] >= current_stop
            hit_target = c["low"] <= target

        if hit_stop: 
            return Exit(start + candle_length, current_stop, stop_reason)
        if hit_target:
            return Exit(start + candle_length, target, "target")

        if breakeven_at_r is not None and not stop_moved:
            best = c["high"] - entry.price if is_long else entry.price - c["low"]
            if best >= breakeven_at_r * risk:
                current_stop = entry.price
                stop_moved = True

    if after_entry.empty:  
        return Exit(entry.time, entry.price, "time")
    last_start = after_entry.index[-1]
    return Exit(last_start + candle_length, float(after_entry.iloc[-1]["close"]), "time")


def run_backtest(
    candles_by_symbol: dict[str, pd.DataFrame],
    spec: StrategySpec,
    cost_pips: float | None = 1.0,
    start: date | None = None,
) -> BacktestResult:
    """`start`: Tage davor nur als Vorlauf benutzen (z. B. für die 50-Tage-Werte der Filter), nicht handeln.
    `cost_pips=None`: Standardkosten je Markt (domain/instruments.py, bei Indizes/Metallen abhängig vom Kurs)."""
    trades: list[Trade] = []
    skipped: list[SkippedDay] = []

    for session in spec.sessions:
        pip = PIP_SIZE[session.symbol]
        module = session.module
        local = candles_by_symbol[session.symbol].tz_convert(session.timezone)
        ranges = daily_ranges(local, session)
        days = {d: candles for d, candles in local.groupby(local.index.date)}  # einmal nach Tagen aufteilen
        features = day_features(local, session) if session.filters else None

        for day_date, row in ranges.iterrows():
            if start is not None and day_date < start:
                continue
            def skip(reason: SkipReason, detail: str | None = None) -> None:
                skipped.append(SkippedDay(date=day_date, session=session.name, reason=reason, detail=detail))

            # 1. Spannen-Filter
            if row.width_pips < session.min_range_pips:
                skip("range_too_narrow", f"{row.width_pips} Pips")
                continue
            if row.width_pips > session.max_range_pips:
                skip("range_too_wide", f"{row.width_pips} Pips")
                continue

            # 1b. Filter-Bausteine (Merkmale stehen bei Einstiegsbeginn fest)
            if features is not None:
                reason = filter_reason(session.filters, features.loc[day_date] if day_date in features.index else None)
                if reason:
                    skip("filtered", reason)
                    continue

            # 2. Einstieg suchen (Ausbruch oder Sweep-Umkehr) + 3. Stop
            day = days[day_date]
            found = entry_and_stop(day, row, session, pip)
            if found is None:
                skip("no_breakout")
                continue
            entry, stop = found
            risk = abs(entry.price - stop)
            stop_pips = round(risk / pip, 1)
            if stop_pips > module.max_stop_pips:
                skip("stop_too_wide", f"Stop {stop_pips} Pips > {module.max_stop_pips}")
                continue

            # 4. Ziel und Trade-Verlauf
            sign = 1 if entry.direction == "long" else -1
            target = entry.price + sign * module.target_r * risk
            exit_ = manage_trade(day, entry, stop, target, module.breakeven_at_r, session.flat_at)

            # 5. Ergebnis in R, abzüglich Kosten
            gross_r = sign * (exit_.price - entry.price) / risk
            cost = cost_pips if cost_pips is not None else cost_in_pips(session.symbol, entry.price)
            r_multiple = gross_r - cost / stop_pips

            trades.append(Trade(
                date=day_date, session=session.name, symbol=session.symbol, direction=entry.direction,
                entry_time=entry.time, entry_price=entry.price,
                stop_price=round(stop, 6), target_price=round(target, 6), stop_pips=stop_pips,
                exit_time=exit_.time, exit_price=exit_.price, exit_reason=exit_.reason,
                r_multiple=round(r_multiple, 3),
            ))

    trades.sort(key=lambda t: t.entry_time)
    return BacktestResult.from_trades(trades, skipped)


if __name__ == "__main__":
    import time as clock

    from domain.strategy import StrategySpec
    from services.market_data import load_candles

    spec = StrategySpec.model_validate({
        "name": "Test",
        "risk": {"risk_per_trade_pct": 0.5, "daily_stop_pct": 1.5, "max_drawdown_pause_pct": 6, "max_trades_per_session": 1},
        "sessions": [{
            "name": "Morgen", "symbol": "GBPUSD",
            "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
            "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
            "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
        }],
    })
    candles = {"GBPUSD": load_candles("GBPUSD", list(range(2016, 2026)))}

    t0 = clock.time()
    for cost in (0.0, 1.0):
        result = run_backtest(candles, spec, cost_pips=cost)
        print(f"Kosten {cost} Pip:", result.model_dump(exclude={"trades", "skipped"}))
    print(f"Laufzeit: {clock.time() - t0:.1f} s")

    print("\nErste 5 Trades:")
    for t in result.trades[:5]:
        print(f"  {t.date} {t.direction:5} {t.entry_time:%H:%M} → {t.exit_reason:9} {t.r_multiple:+.2f} R")

    print("\nPro Jahr (mit Kosten):")
    by_year: dict[int, list[float]] = {}
    for t in result.trades:
        by_year.setdefault(t.date.year, []).append(t.r_multiple)
    for year, rs in by_year.items():
        print(f"  {year}: {len(rs):3} Trades, Summe {sum(rs):+6.1f} R, Ø {sum(rs) / len(rs):+.3f} R")
