"""Live-Ansicht: heutige Kerzen + was die Strategie heute tun würde.

Nutzt dieselbe Logik wie der Backtest (daily_ranges, find_entry, manage_trade) – nur auf den heutigen Kerzen.
Datenquelle: Yahoo Finance über yfinance (kostenlos, ggf. leicht verzögert). Keine Orders, nur Anzeige.
"""

import time as clock
from datetime import datetime, timedelta

import pandas as pd
import yfinance as yf

from domain.backtest import find_entry, manage_trade
from domain.ranges import PIP_SIZE, daily_ranges
from domain.strategy import SessionRule, StrategySpec

SYMBOLS = list(PIP_SIZE)  # z. B. ["GBPUSD", "USDJPY"] – neuer Markt = neuer Eintrag in PIP_SIZE
CACHE_SECONDS = 60
_cache: dict[str, tuple[float, pd.DataFrame]] = {}


def fetch_intraday(symbol: str) -> pd.DataFrame:
    """5-Minuten-Kerzen der letzten Tage in UTC, Spalten open/high/low/close. 60 s Cache, um Yahoo zu schonen."""
    cached = _cache.get(symbol)
    if cached and clock.time() - cached[0] < CACHE_SECONDS:
        return cached[1]

    raw = yf.Ticker(f"{symbol}=X").history(period="5d", interval="5m")
    if raw.empty:
        raise RuntimeError(f"Keine Live-Daten für {symbol}")
    df = raw.rename(columns=str.lower)[["open", "high", "low", "close"]]
    df.index = df.index.tz_convert("UTC")
    _cache[symbol] = (clock.time(), df)
    return df


def _at(day, t, tz) -> str:
    return pd.Timestamp(datetime.combine(day, t)).tz_localize(tz).isoformat()


def session_view(candles_utc: pd.DataFrame, session: SessionRule, now: pd.Timestamp | None = None) -> dict:
    """Status der Session am letzten Handelstag in den Daten + alle Linien für den Chart."""
    tz = session.timezone
    pip = PIP_SIZE[session.symbol]
    module = session.module
    local = candles_utc.tz_convert(tz)
    now = (now or pd.Timestamp.now(tz="UTC")).tz_convert(tz)

    # Nur abgeschlossene Kerzen benutzen (die laufende Kerze kann sich noch ändern)
    candle_length = timedelta(minutes=5)
    local = local[local.index + candle_length <= now]
    day = local.index[-1].date()
    today = local[local.index.date == day]

    view: dict = {
        "session": session.name,
        "symbol": session.symbol,
        "date": day.isoformat(),
        "timezone": tz,
        "times": {
            "range_start": _at(day, session.range_start, tz),
            "range_end": _at(day, session.range_end, tz),
            "entry_start": _at(day, session.entry_start, tz),
            "entry_end": _at(day, session.entry_end, tz),
            "flat_at": _at(day, session.flat_at, tz),
        },
        "levels": {},
        "trade": None,
    }

    t_now = now.time() if now.date() == day else datetime.max.time()  # vergangener Tag → alles vorbei

    def done(status: str, text: str) -> dict:
        view["status"], view["status_text"] = status, text
        return view

    if t_now < session.range_start:
        return done("waiting_range", f"Referenz-Spanne beginnt um {session.range_start:%H:%M}")

    in_range = today.between_time(session.range_start, session.range_end)
    if in_range.empty:
        return done("no_data", "Keine Kerzen in der Referenz-Spanne (Wochenende/Feiertag?)")

    high, low = float(in_range.high.max()), float(in_range.low.min())
    width = round((high - low) / pip, 1)
    view["levels"] = {
        "range_high": high, "range_low": low, "range_mid": (high + low) / 2,
        "long_trigger": high + module.buffer_pips * pip, "short_trigger": low - module.buffer_pips * pip,
        "width_pips": width,
    }

    if t_now <= session.range_end:
        return done("range_building", f"Spanne bildet sich: bisher {width} Pips")
    if not session.min_range_pips <= width <= session.max_range_pips:
        return done("filtered", f"Spanne {width} Pips – außerhalb {session.min_range_pips}–{session.max_range_pips}, heute kein Trade")

    rng = daily_ranges(today, session).iloc[-1]
    entry = find_entry(today, rng.range_high, rng.range_low, session, pip)
    if entry is None:
        if t_now < session.entry_end:
            lt, st = view["levels"]["long_trigger"], view["levels"]["short_trigger"]
            return done("waiting_breakout", f"Wartet auf Ausbruch: Long über {lt:.5f}, Short unter {st:.5f} (bis {session.entry_end:%H:%M})")
        return done("no_breakout", "Kein Ausbruch im Einstiegsfenster – heute kein Trade")

    stop = float(rng.range_mid if module.stop == "range_middle" else (rng.range_low if entry.direction == "long" else rng.range_high))
    risk = abs(entry.price - stop)
    stop_pips = float(round(risk / pip, 1))
    sign = 1 if entry.direction == "long" else -1
    target = entry.price + sign * module.target_r * risk
    view["levels"] |= {"entry": entry.price, "stop": stop, "target": target}

    if stop_pips > module.max_stop_pips:
        return done("stop_too_wide", f"Ausbruch {entry.direction} um {entry.time:%H:%M}, aber Stop {stop_pips} Pips > {module.max_stop_pips} – kein Trade")

    exit_ = manage_trade(today, entry, stop, target, module.breakeven_at_r, session.flat_at)
    still_open = exit_.reason == "time" and t_now < session.flat_at
    last_close = float(today.close.iloc[-1])
    r_now = sign * ((last_close if still_open else exit_.price) - entry.price) / risk

    view["trade"] = {
        "direction": entry.direction, "entry_time": entry.time.isoformat(), "entry_price": entry.price,
        "stop": stop, "target": target, "stop_pips": stop_pips,
        "exit_time": None if still_open else exit_.time.isoformat(),
        "exit_price": None if still_open else exit_.price,
        "exit_reason": None if still_open else exit_.reason,
        "r": round(float(r_now), 2),
    }
    label = "Long" if entry.direction == "long" else "Short"
    if still_open:
        return done("open", f"{label} offen seit {entry.time:%H:%M} @ {entry.price:.5f} – aktuell {r_now:+.2f} R")
    reasons = {"stop": "Stop", "target": "Ziel", "breakeven": "Einstand", "time": "Zeitausstieg"}
    return done("closed", f"{label} {entry.time:%H:%M} → {reasons[exit_.reason]} {exit_.time:%H:%M}: {r_now:+.2f} R")


def candles_json(candles_utc: pd.DataFrame) -> list[dict]:
    return [
        {"time": ts.isoformat(), "open": round(r.open, 6), "high": round(r.high, 6),
         "low": round(r.low, 6), "close": round(r.close, 6)}
        for ts, r in candles_utc.iterrows()
    ]


def live_view(spec: StrategySpec, symbol: str | None = None) -> dict:
    """Alle verfügbaren Kerzen eines Marktes + die Sessions der Strategie, die diesen Markt handeln."""
    symbol = symbol or spec.sessions[0].symbol
    if symbol not in SYMBOLS:
        raise ValueError(f"Markt {symbol} wird nicht unterstützt")

    candles = fetch_intraday(symbol)
    sessions = []
    for session in spec.sessions:
        if session.symbol != symbol:
            continue
        try:
            sessions.append(session_view(candles, session))
        except Exception as e:  # Live-Daten sind „Best Effort“ – eine Session soll nicht alles abbrechen
            sessions.append({"session": session.name, "symbol": symbol, "status": "error", "status_text": str(e)})

    return {
        "generated_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "source": "Yahoo Finance (yfinance)",
        "symbol": symbol,
        "symbols": SYMBOLS,
        "timezone": spec.sessions[0].timezone,
        "candles": candles_json(candles),
        "sessions": sessions,
    }


if __name__ == "__main__":
    import json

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
    for sym in SYMBOLS:
        r = live_view(spec, sym)
        print(sym, len(r["candles"]), "Kerzen,", len(r["sessions"]), "Session(s) als Overlay")
    result = live_view(spec, "GBPUSD")
    s = result["sessions"][0]
    print(s["date"], s["status"], "–", s["status_text"])
    print("Linien:", json.dumps(s.get("levels"), indent=1))
    print("Trade:", s.get("trade"))
