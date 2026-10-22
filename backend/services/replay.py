from datetime import date

import pandas as pd

from domain.features import day_features
from domain.instruments import INSTRUMENTS
from domain.signals import evaluate_days
from domain.strategy import StrategySpec
from services.live import candles_json, instrument_json, session_opens, session_view
from services.market_data import available_years, load_candles


def replay_view(spec: StrategySpec, day: date, symbol: str | None = None) -> dict:
    symbol = symbol or spec.sessions[0].symbol
    years_have = available_years(symbol)
    if not years_have:
        raise ValueError(f"Für {symbol} liegen keine historischen Kursdaten vor (backend/data/HistData/{symbol})")
    first_day, last_day = date(years_have[0], 1, 1), date(years_have[-1], 12, 31)
    if not first_day <= day <= last_day:
        raise ValueError(f"Kursdaten für {symbol} gibt es von {first_day.year} bis {last_day.year}")

    tz = spec.sessions[0].timezone
    mine = [s for s in spec.sessions if s.symbol == symbol]
    # Strategie-Logik auf M5 (wie im Backtest). Vorjahr laden: in der ersten Januarwoche für den Vortag,
    # mit Filtern immer (die Merkmale brauchen ~50 Handelstage Vorlauf).
    needs_prev = any(s.filters for s in mine) or (day.month == 1 and day.day <= 7)
    years = [day.year - 1, day.year] if needs_prev and day.year > first_day.year else [day.year]
    m5_year = load_candles(symbol, years)
    m1_year = load_candles(symbol, [day.year], timeframe="1min")  # für den Chart

    start = pd.Timestamp(day).tz_localize(tz)
    end = start + pd.Timedelta(days=1)
    lo, hi = start.tz_convert("UTC"), end.tz_convert("UTC")
    day_candles = m5_year[(m5_year.index >= lo) & (m5_year.index < hi)]
    day_m1 = m1_year[(m1_year.index >= lo) & (m1_year.index < hi)]
    if day_candles.empty:
        raise LookupError(f"Am {day:%d.%m.%Y} gibt es keine Kurse (Wochenende oder Feiertag)")

    now = (end - pd.Timedelta(minutes=1)).tz_convert("UTC")
    # Ein paar Tage davor mitgeben, damit session_view den Vortag (Hoch/Tief) findet
    with_prev = m5_year[(m5_year.index >= (start - pd.Timedelta(days=5)).tz_convert("UTC")) & (m5_year.index < hi)]
    # Merkmale wie im Backtest: aus allen geladenen M5-Kerzen bis einschließlich dieses Tages
    features = {s.name: day_features(m5_year[m5_year.index < hi], s) for s in mine if s.filters}
    sessions = [session_view(with_prev, s, now=now, features=features.get(s.name)) for s in mine]
    signals = [sig.model_dump(mode="json") for s in mine
               for sig in evaluate_days(day_candles, s, min_candles=1, features=features.get(s.name))]

    return {
        "mode": "replay",
        "date": day.isoformat(),
        "source": "HistData (historisch)",
        "symbol": symbol,
        "symbols": [s for s in INSTRUMENTS if available_years(s)],
        "instrument": instrument_json(symbol),
        "timezone": tz,
        "available": {"from": first_day.isoformat(), "to": last_day.isoformat()},
        "base_minutes": 1,
        "candles": candles_json(day_m1),
        "opens": session_opens(day_m1),
        "signals": signals,
        "sessions": sessions,
    }


if __name__ == "__main__":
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
    for d in (date(2025, 1, 2), date(2025, 1, 3), date(2025, 1, 7), date(2025, 1, 14), date(2025, 1, 15)):
        s = replay_view(spec, d)["sessions"][0]
        print(d, s["status"], "–", s["status_text"])
    try:
        replay_view(spec, date(2025, 1, 4))
    except LookupError as e:
        print("Samstag:", e)
