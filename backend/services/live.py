import time as clock
from datetime import datetime, timedelta

import pandas as pd
import yfinance as yf

from domain.backtest import entry_and_stop, manage_trade
from domain.features import day_features, filter_reason
from domain.instruments import INSTRUMENTS, instrument
from domain.ranges import PIP_SIZE, daily_ranges
from domain.risk import pip_value_usd
from domain.signals import evaluate_days
from domain.strategy import SessionRule, StrategySpec
from domain.zones import detect_all_zones

SYMBOLS = list(INSTRUMENTS)  # alle hinterlegten Märkte (Live braucht keine HistData-Dateien)
CACHE_SECONDS = 60
HISTORY_CACHE_SECONDS = 3600
_cache: dict[str, tuple[float, pd.DataFrame]] = {}
_history_cache: dict[str, tuple[float, pd.DataFrame]] = {}


def drop_weekend(df: pd.DataFrame) -> pd.DataFrame:
    """Devisenmarkt ist von Freitag ~23:00 bis Sonntag ~23:00 (deutsche Zeit) zu. Yahoo liefert dazwischen
    trotzdem vereinzelt „leere“ Kerzen (Open = High = Low = Close) – die verfälschen Chart und Tageswahl."""
    berlin = df.index.tz_convert("Europe/Berlin")
    weekday, hour = berlin.weekday, berlin.hour
    closed = (weekday == 5) | ((weekday == 6) & (hour < 22)) | ((weekday == 4) & (hour >= 23))
    flat = (df["high"] == df["low"]).to_numpy()
    return df[~(closed & flat) & ~(weekday == 5)]


def to_m5(m1: pd.DataFrame) -> pd.DataFrame:
    return m1.resample("5min").agg({"open": "first", "high": "max", "low": "min", "close": "last"}).dropna()


def fetch_intraday(symbol: str) -> pd.DataFrame:
    cached = _cache.get(symbol)
    if cached and clock.time() - cached[0] < CACHE_SECONDS:
        return cached[1]

    raw = yf.Ticker(instrument(symbol).yahoo).history(period="5d", interval="1m")
    if raw.empty:
        raise RuntimeError(f"Keine Live-Daten für {symbol}")
    df = raw.rename(columns=str.lower)[["open", "high", "low", "close"]]
    df.index = df.index.tz_convert("UTC")
    df = drop_weekend(df)
    _cache[symbol] = (clock.time(), df)
    return df


def fetch_history(symbol: str) -> pd.DataFrame:
    """Stundenkerzen der letzten Monate – Yahoo liefert 1m nur für ~5 Tage, die Filter brauchen ~50 Handelstage
    Vorlauf. Aus den Stundenkerzen werden die Vortage nach deutscher Zeit gebaut (wie im Backtest aus M5)."""
    cached = _history_cache.get(symbol)
    if cached and clock.time() - cached[0] < HISTORY_CACHE_SECONDS:
        return cached[1]
    raw = yf.Ticker(instrument(symbol).yahoo).history(period="6mo", interval="1h")
    if raw.empty:
        raise RuntimeError(f"Keine Stundenkerzen für {symbol}")
    df = raw.rename(columns=str.lower)[["open", "high", "low", "close"]]
    df.index = df.index.tz_convert("UTC")
    df = drop_weekend(df)
    _history_cache[symbol] = (clock.time(), df)
    return df


def _at(day, t, tz) -> str:
    return pd.Timestamp(datetime.combine(day, t)).tz_localize(tz).isoformat()


def session_view(
    candles_utc: pd.DataFrame, session: SessionRule, now: pd.Timestamp | None = None,
    features: pd.DataFrame | None = None,
    account: float = 100_000, risk_pct: float = 0.5,
) -> dict:
    """`features` = `day_features(...)`; nur nötig, wenn die Sitzung Filter hat."""
    tz = session.timezone
    pip = PIP_SIZE[session.symbol]
    dg = instrument(session.symbol).digits  # Nachkommastellen für Kurse in den Status-Texten
    module = session.module
    local = candles_utc.tz_convert(tz)
    now = (now or pd.Timestamp.now(tz="UTC")).tz_convert(tz)

    candle_length = timedelta(minutes=5)
    local = local[local.index + candle_length <= now]
    trading_days = sorted({d for d in local.index.date if d.weekday() < 5})
    day = trading_days[-1] if trading_days else local.index[-1].date()  # am Wochenende → Freitag
    today = local[local.index.date == day]
    counts = pd.Series(local.index.date).value_counts()
    earlier = [d for d in trading_days if d < day and counts.get(d, 0) >= 100]
    prev = local[local.index.date == earlier[-1]] if earlier else None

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
         "prev_day": {"date": earlier[-1].isoformat(), "high": float(prev.high.max()), "low": float(prev.low.min())}
        if prev is not None and not prev.empty else None,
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
    if module.type == "sweep":
        # Sweep-Umkehr: unter dem Tief „einsammeln“ → Long, über dem Hoch → Short (Einstieg erst beim Schluss zurück in der Spanne)
        long_trigger, short_trigger = low - module.sweep_pips * pip, high + module.sweep_pips * pip
    else:
        long_trigger, short_trigger = high + module.buffer_pips * pip, low - module.buffer_pips * pip
    view["levels"] = {
        "range_high": high, "range_low": low, "range_mid": (high + low) / 2,
        "long_trigger": long_trigger, "short_trigger": short_trigger, "width_pips": width,
    }

    if t_now <= session.range_end:
        return done("range_building", f"Spanne bildet sich: bisher {width} Pips")
    if not session.min_range_pips <= width <= session.max_range_pips:
        return done("filtered", f"Spanne {width} Pips – außerhalb {session.min_range_pips}–{session.max_range_pips}, heute kein Trade")
    if session.filters:
        row = features.loc[day] if features is not None and day in features.index else None
        blocked = filter_reason(session.filters, row)
        if blocked:
            return done("filtered", f"{blocked} – heute kein Trade")

    rng = daily_ranges(today, session).iloc[-1]
    found = entry_and_stop(today, rng, session, pip)
    if found is None:
        if t_now < session.entry_end:
            if module.type == "sweep":
                return done("waiting_breakout", f"Wartet auf Sweep: über {short_trigger:.{dg}f} → Short, unter {long_trigger:.{dg}f} → Long, "
                                                f"jeweils erst beim Schluss zurück in der Spanne (bis {session.entry_end:%H:%M})")
            return done("waiting_breakout", f"Wartet auf Ausbruch: Long über {long_trigger:.{dg}f}, Short unter {short_trigger:.{dg}f} (bis {session.entry_end:%H:%M})")
        return done("no_breakout", f"Kein {'Sweep' if module.type == 'sweep' else 'Ausbruch'} im Einstiegsfenster – heute kein Trade")

    entry, stop = found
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

    risk_usd = account * risk_pct / 100
    pv = pip_value_usd(session.symbol, entry.price)
    lots = risk_usd / (stop_pips * pv)
    pnl_usd = round(float(r_now) * risk_usd, 2)

    view["trade"] = {
        "direction": entry.direction, "entry_time": entry.time.isoformat(), "entry_price": entry.price,
        "stop": stop, "target": target, "stop_pips": stop_pips,
        "exit_time": None if still_open else exit_.time.isoformat(),
        "exit_price": None if still_open else exit_.price,
        "exit_reason": None if still_open else exit_.reason,
        "r": round(float(r_now), 2),
    }
    view["position"] = {
        "account": account,
        "risk_pct": risk_pct,
        "risk_usd": round(risk_usd, 2),
        "lots": round(lots, 2),
        "pip_value_usd": round(pv, 2),
        "pnl_usd": pnl_usd,
        "pnl_pct": round(pnl_usd / account * 100, 3),
    }
    label = "Long" if entry.direction == "long" else "Short"
    if still_open:
        return done("open", f"{label} offen seit {entry.time:%H:%M} @ {entry.price:.{dg}f} – aktuell {r_now:+.2f} R")
    reasons = {"stop": "Stop", "target": "Ziel", "breakeven": "Einstand", "time": "Zeitausstieg"}
    return done("closed", f"{label} {entry.time:%H:%M} → {reasons[exit_.reason]} {exit_.time:%H:%M}: {r_now:+.2f} R")


MARKET_OPENS = [
    ("Tokio", "Asia/Tokyo", "09:00"),
    ("London", "Europe/London", "08:00"),
    ("New York", "America/New_York", "09:30"),
]


def session_opens(candles_utc: pd.DataFrame) -> list[dict]:
    if candles_utc.empty:
        return []
    first, last = candles_utc.index[0], candles_utc.index[-1]
    days = pd.date_range(first.normalize() - pd.Timedelta(days=1), last.normalize() + pd.Timedelta(days=1), freq="D")
    opens = []
    for d in days:
        if d.weekday() >= 5:
            continue
        for name, tz, hhmm in MARKET_OPENS:
            t = pd.Timestamp(f"{d.date()} {hhmm}").tz_localize(tz).tz_convert("UTC")
            if first <= t <= last:
                opens.append({"time": t.isoformat(), "label": name})
    return sorted(opens, key=lambda o: o["time"])


def instrument_json(symbol: str) -> dict:
    """Was das Frontend für den Chart braucht: Name, Einheit, Nachkommastellen, Größe einer Einheit."""
    inst = instrument(symbol)
    return {"symbol": inst.symbol, "label": inst.label, "pip": inst.pip, "unit": inst.unit, "digits": inst.digits,
            "source": inst.yahoo}


def candles_json(candles_utc: pd.DataFrame) -> list[dict]:
    return [
        {"time": ts.isoformat(), "open": round(r.open, 6), "high": round(r.high, 6),
         "low": round(r.low, 6), "close": round(r.close, 6)}
        for ts, r in candles_utc.iterrows()
    ]


def live_view(spec: StrategySpec, symbol: str | None = None, account: float = 100_000, risk_pct: float = 0.5) -> dict:
    symbol = symbol or spec.sessions[0].symbol
    if symbol not in SYMBOLS:
        raise ValueError(f"Markt {symbol} wird nicht unterstützt")

    m1 = fetch_intraday(symbol)
    m5 = to_m5(m1)  
    now = pd.Timestamp.now(tz="UTC")
    mine = [s for s in spec.sessions if s.symbol == symbol]

    # Merkmale für die Filter: Spanne aus M5, Vortage aus Stundenkerzen (ohne Historie → Filter blockieren ehrlich)
    features: dict[str, pd.DataFrame | None] = {}
    for session in mine:
        if session.filters:
            try:
                features[session.name] = day_features(m5, session, history_utc=fetch_history(symbol))
            except Exception:
                features[session.name] = None

    signals = [sig.model_dump(mode="json") for session in mine
               for sig in evaluate_days(m5, session, now, features=features.get(session.name))]
    sessions = []
    for session in mine:
        try:
            sessions.append(session_view(m5, session, features=features.get(session.name), account=account, risk_pct=risk_pct))
        except Exception as e:  
            sessions.append({"session": session.name, "symbol": symbol, "status": "error", "status_text": str(e)})

    pip = PIP_SIZE.get(symbol, 0.0001)
    tz = spec.sessions[0].timezone if mine else "Europe/Berlin"
    zones = detect_all_zones(m1, pip_size=pip, timezone=tz)

    return {
        "generated_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "source": "Yahoo Finance (yfinance)",
        "symbol": symbol,
        "symbols": SYMBOLS,
        "instrument": instrument_json(symbol),
        "timezone": tz,
        "base_minutes": 1,
        "candles": candles_json(m1),
        "opens": session_opens(m1),
        "signals": signals,
        "sessions": sessions,
        "zones": zones,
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
