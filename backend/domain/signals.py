from datetime import date, datetime, time
from typing import Literal

import pandas as pd
from pydantic import BaseModel

from domain.backtest import find_entry, manage_trade
from domain.features import filter_reason
from domain.ranges import PIP_SIZE, daily_ranges
from domain.strategy import SessionRule

SignalStatus = Literal["traded", "open", "filtered", "no_breakout", "stop_too_wide", "waiting"]
Outcome = Literal["win", "loss", "flat"]

OUTCOME_TOLERANCE_R = 0.05


class DaySignal(BaseModel):
    date: date
    session: str
    symbol: str
    status: SignalStatus
    reason: str  

    range_high: float | None = None
    range_low: float | None = None

    direction: Literal["long", "short"] | None = None
    entry_time: datetime | None = None
    entry_price: float | None = None
    stop: float | None = None
    target: float | None = None

    exit_time: datetime | None = None
    exit_price: float | None = None
    exit_reason: str | None = None  
    r: float | None = None  
    outcome: Outcome | None = None  


def outcome_of(r: float) -> Outcome:
    if r > OUTCOME_TOLERANCE_R:
        return "win"
    if r < -OUTCOME_TOLERANCE_R:
        return "loss"
    return "flat"


def evaluate_day(
    day: pd.DataFrame, session: SessionRule, now: time | None = None, features: pd.DataFrame | None = None,
) -> DaySignal:
    """`features` = `day_features(...)`; nur nötig, wenn die Sitzung Filter hat (fehlt die Zeile → kein Trade)."""
    pip = PIP_SIZE[session.symbol]
    module = session.module
    base = {"date": day.index[0].date(), "session": session.name, "symbol": session.symbol}

    if now is not None and now < session.range_start:
        return DaySignal(**base, status="waiting", reason=f"Spanne beginnt um {session.range_start:%H:%M}")

    in_range = day.between_time(session.range_start, session.range_end)
    if in_range.empty:
        return DaySignal(**base, status="filtered", reason="Keine Kerzen in der Spanne")

    high, low = float(in_range.high.max()), float(in_range.low.min())
    width = round((high - low) / pip, 1)
    base |= {"range_high": high, "range_low": low}

    if now is not None and now <= session.range_end:
        return DaySignal(**base, status="waiting", reason=f"Spanne bildet sich ({width} Pips)")
    if not session.min_range_pips <= width <= session.max_range_pips:
        return DaySignal(**base, status="filtered", reason=f"Spanne {width} Pips")
    if session.filters:
        day_date = day.index[0].date()
        row = features.loc[day_date] if features is not None and day_date in features.index else None
        blocked = filter_reason(session.filters, row)
        if blocked:
            return DaySignal(**base, status="filtered", reason=blocked)

    rng = daily_ranges(day, session).iloc[-1]
    entry = find_entry(day, rng.range_high, rng.range_low, session, pip)
    if entry is None:
        if now is not None and now < session.entry_end:
            return DaySignal(**base, status="waiting", reason="Wartet auf Ausbruch")
        return DaySignal(**base, status="no_breakout", reason="Kein Ausbruch")

    if module.stop == "range_middle":
        stop = float(rng.range_mid)
    else:
        stop = float(rng.range_low if entry.direction == "long" else rng.range_high)
    risk = abs(entry.price - stop)
    stop_pips = round(risk / pip, 1)
    sign = 1 if entry.direction == "long" else -1
    target = entry.price + sign * module.target_r * risk
    base |= {"direction": entry.direction, "entry_time": entry.time, "entry_price": entry.price,
             "stop": stop, "target": target}

    if stop_pips > module.max_stop_pips:
        return DaySignal(**base, status="stop_too_wide", reason=f"Stop {stop_pips} Pips > {module.max_stop_pips}")

    exit_ = manage_trade(day, entry, stop, target, module.breakeven_at_r, session.flat_at)
    still_open = exit_.reason == "time" and now is not None and now < session.flat_at
    if still_open:
        r_now = sign * (float(day.close.iloc[-1]) - entry.price) / risk
        return DaySignal(**base, status="open", reason="Trade läuft", r=round(r_now, 2))

    r = sign * (exit_.price - entry.price) / risk
    return DaySignal(
        **base, status="traded", reason={"stop": "Stop", "target": "Ziel", "breakeven": "Einstand", "time": "Zeitausstieg"}[exit_.reason],
        exit_time=exit_.time, exit_price=exit_.price, exit_reason=exit_.reason,
        r=round(r, 2), outcome=outcome_of(r),
    )


def evaluate_days(
    candles_utc: pd.DataFrame,
    session: SessionRule,
    now: pd.Timestamp | None = None,
    min_candles: int = 100,
    features: pd.DataFrame | None = None,
) -> list[DaySignal]:
    local = candles_utc.tz_convert(session.timezone)
    now_local = now.tz_convert(session.timezone) if now is not None else None
    if now_local is not None:
        local = local[local.index + pd.Timedelta(minutes=5) <= now_local]  # nur abgeschlossene Kerzen

    signals = []
    for day_date, day in local.groupby(local.index.date):
        if day_date.weekday() >= 5:
            continue
        is_today = now_local is not None and day_date == now_local.date()
        if len(day) < min_candles and not is_today:
            continue
        signals.append(evaluate_day(day, session, now_local.time() if is_today else None, features))
    return signals


if __name__ == "__main__":
    from services.market_data import load_candles

    morning = SessionRule.model_validate({
        "name": "Morgen", "symbol": "GBPUSD",
        "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
        "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
        "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
    })
    candles = load_candles("GBPUSD", [2025])
    january = candles[candles.index < pd.Timestamp("2025-01-17", tz="UTC")]
    for s in evaluate_days(january, morning):
        print(s.date, f"{s.status:13}", f"{s.outcome or '':5}", f"{s.r if s.r is not None else '':>6}", s.reason)
