from datetime import date, datetime
from typing import Literal, NamedTuple

import pandas as pd
from pydantic import BaseModel

from domain.strategy import SessionRule

Direction = Literal["long", "short"]
ExitReason = Literal["stop", "target", "breakeven", "time"]
SkipReason = Literal["range_too_narrow", "range_too_wide", "no_breakout", "stop_too_wide"]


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
    """Ein gefundener Einstieg: Richtung, Zeitpunkt (Schluss der Kerze) und Preis."""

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
    """Erste Kerze im Einstiegsfenster, die außerhalb von Spanne + Puffer SCHLIESST.

    day: Kerzen EINES Tages in der Zeitzone der Session
    """
    # Kerzen, die im Fenster beginnen (09:00 … 10:25). Die 10:30-Kerze schließt erst 10:35 → nicht mehr.
    window = day.between_time(session.entry_start, session.entry_end, inclusive="left")
    buffer = session.module.buffer_pips * pip
    candle_length = day.index.to_series().diff().min()  # 5 Minuten bei M5

    for start, candle in window.iterrows():
        close_time = start + candle_length  # gehandelt wird erst, wenn die Kerze fertig ist
        if candle["close"] > range_high + buffer:
            return Entry("long", close_time, float(candle["close"]))
        if candle["close"] < range_low - buffer:
            return Entry("short", close_time, float(candle["close"]))
    return None


def manage_trade():
    ...  # kommt danach


def run_backtest(candles, spec):
    ...  # kommt zum Schluss


if __name__ == "__main__":
    from domain.ranges import PIP_SIZE, daily_ranges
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
    session = spec.sessions[0]
    candles = load_candles("GBPUSD", [2025]).tz_convert(session.timezone)
    ranges = daily_ranges(candles, session)

    # find_entry für die ersten 8 Tage im Januar
    for day_date, row in ranges.head(8).iterrows():
        day = candles[candles.index.date == day_date]
        entry = find_entry(day, row.range_high, row.range_low, session, PIP_SIZE[session.symbol])
        print(day_date, f"Spanne {row.range_low:.5f}–{row.range_high:.5f}", "→", entry)

    # BacktestResult mit ein paar ausgedachten Ergebnissen
    def fake(r: float) -> Trade:
        return Trade(date="2025-01-02", session="Morgen", symbol="GBPUSD", direction="long",
                     entry_time="2025-01-02T09:00:00+01:00", entry_price=1, stop_price=1, target_price=1, stop_pips=10,
                     exit_time="2025-01-02T10:00:00+01:00", exit_price=1, exit_reason="time", r_multiple=r)

    result = BacktestResult.from_trades(
        [fake(x) for x in [1.5, -1, -1, 1.5, 0, -1, 1.5]],
        [SkippedDay(date="2025-01-09", session="Morgen", reason="range_too_wide")],
    )
    print(result.model_dump(exclude={"trades", "skipped"}))
