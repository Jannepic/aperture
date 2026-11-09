"""Trendflow Alert – macOS-Benachrichtigungen für Trading-Signale.

Läuft im Hintergrund, checkt alle 30 Sekunden den Markt und schickt eine
Benachrichtigung wenn ein Entry erkannt wird.

Aufruf:
    python alert.py                          # Defaults: GBPJPY, 10000€, 0.5%, Morgen 09:00–11:30
    python alert.py --symbol GBPUSD --account 100000 --risk 0.5
    python alert.py --session abend          # Abendsession 18:00–22:00
"""

from __future__ import annotations

import argparse
import subprocess
import time as clock
from datetime import time

import pandas as pd
import yfinance as yf

from domain.instruments import instrument
from domain.ranges import PIP_SIZE, daily_ranges
from domain.backtest import entry_and_stop, manage_trade
from domain.risk import pip_value_usd
from domain.strategy import SessionRule
from domain.zones import detect_order_blocks, detect_fvgs

# ── Vordefinierte Sessions ──────────────────────────────────

SESSIONS = {
    "morgen": SessionRule.model_validate({
        "name": "Morgen", "symbol": "GBPJPY",
        "range_start": "01:00", "range_end": "08:59",
        "min_range_pips": 15, "max_range_pips": 80,
        "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
        "module": {"type": "breakout", "buffer_pips": 2, "stop": "range_opposite",
                   "max_stop_pips": 50, "target_r": 1.5, "breakeven_at_r": 1.0},
    }),
    "abend": SessionRule.model_validate({
        "name": "Abend", "symbol": "GBPJPY",
        "range_start": "14:00", "range_end": "17:59",
        "min_range_pips": 15, "max_range_pips": 80,
        "entry_start": "18:00", "entry_end": "21:00", "flat_at": "22:00",
        "module": {"type": "breakout", "buffer_pips": 2, "stop": "range_opposite",
                   "max_stop_pips": 50, "target_r": 1.5, "breakeven_at_r": 1.0},
    }),
}

# ── macOS Benachrichtigung ──────────────────────────────────

def notify(title: str, message: str, sound: str = "default"):
    """Sendet eine native macOS-Benachrichtigung."""
    subprocess.run([
        "osascript", "-e",
        f'display notification "{message}" with title "{title}" sound name "{sound}"'
    ], check=False)
    print(f"🔔 {title}: {message}")


def notify_entry(direction: str, entry_price: float, stop: float, target: float,
                 stop_pips: float, lots: float, risk_eur: float, symbol: str, digits: int):
    """Sendet die Entry-Benachrichtigung mit allen Details."""
    arrow = "▲ LONG" if direction == "long" else "▼ SHORT"
    notify(
        f"{arrow} {symbol}",
        f"Entry: {entry_price:.{digits}f}  |  Stop: {stop:.{digits}f} ({stop_pips:.0f} Pips)  |  "
        f"Ziel: {target:.{digits}f}  |  {lots:.2f} Lots  |  Risiko: {risk_eur:.0f}€"
    )


def notify_status(message: str, symbol: str):
    notify(f"📊 {symbol}", message)

# ── Hauptlogik ──────────────────────────────────────────────

def fetch_m1(symbol: str) -> pd.DataFrame:
    inst = instrument(symbol)
    raw = yf.Ticker(inst.yahoo).history(period="5d", interval="1m")
    if raw.empty:
        raise RuntimeError(f"Keine Daten für {symbol}")
    df = raw.rename(columns=str.lower)[["open", "high", "low", "close"]]
    df.index = df.index.tz_convert("UTC")
    return df


def to_m5(m1: pd.DataFrame) -> pd.DataFrame:
    return m1.resample("5min").agg(
        {"open": "first", "high": "max", "low": "min", "close": "last"}
    ).dropna()


def check_session(m5: pd.DataFrame, session: SessionRule, account: float, risk_pct: float) -> dict:
    """Prüft den aktuellen Status einer Session. Gibt ein Dict mit Status + Details zurück."""
    tz = session.timezone
    pip = PIP_SIZE[session.symbol]
    inst = instrument(session.symbol)
    module = session.module

    local = m5.tz_convert(tz)
    now = pd.Timestamp.now(tz="UTC").tz_convert(tz)
    t_now = now.time()

    trading_days = sorted({d for d in local.index.date if d.weekday() < 5})
    if not trading_days:
        return {"status": "no_data", "text": "Keine Handelstage"}

    day = trading_days[-1]
    today = local[local.index.date == day]

    if t_now < session.range_start:
        return {"status": "waiting_range", "text": f"Spanne beginnt um {session.range_start:%H:%M}"}

    in_range = today.between_time(session.range_start, session.range_end)
    if in_range.empty:
        return {"status": "no_data", "text": "Keine Kerzen in der Spanne"}

    high, low = float(in_range.high.max()), float(in_range.low.min())
    width = round((high - low) / pip, 1)

    if t_now <= session.range_end:
        return {"status": "range_building", "text": f"Spanne: {width} Pips (bildet sich noch)"}

    if not session.min_range_pips <= width <= session.max_range_pips:
        return {"status": "filtered", "text": f"Spanne {width} Pips – außerhalb {session.min_range_pips}–{session.max_range_pips}"}

    long_trigger = high + module.buffer_pips * pip
    short_trigger = low - module.buffer_pips * pip

    rng = daily_ranges(today, session).iloc[-1]
    found = entry_and_stop(today, rng, session, pip)

    if found is None:
        if t_now < session.entry_end:
            return {
                "status": "waiting_breakout",
                "text": f"Wartet auf Ausbruch: Long > {long_trigger:.{inst.digits}f}, Short < {short_trigger:.{inst.digits}f}",
                "levels": {"high": high, "low": low, "long": long_trigger, "short": short_trigger, "width": width},
            }
        return {"status": "no_breakout", "text": "Kein Ausbruch im Einstiegsfenster"}

    entry, stop = found
    risk = abs(entry.price - stop)
    stop_pips = round(risk / pip, 1)
    sign = 1 if entry.direction == "long" else -1
    target = entry.price + sign * module.target_r * risk

    if stop_pips > module.max_stop_pips:
        return {"status": "stop_too_wide", "text": f"Stop {stop_pips} Pips > {module.max_stop_pips}"}

    # Position berechnen
    risk_money = account * risk_pct / 100
    pv = pip_value_usd(session.symbol, entry.price)
    lots = risk_money / (stop_pips * pv)

    # Exit prüfen
    exit_ = manage_trade(today, entry, stop, target, module.breakeven_at_r, session.flat_at)
    still_open = exit_.reason == "time" and t_now < session.flat_at

    return {
        "status": "entry" if still_open or exit_.reason != "time" else "closed",
        "text": f"{'LONG' if entry.direction == 'long' else 'SHORT'} @ {entry.price:.{inst.digits}f}",
        "direction": entry.direction,
        "entry_price": entry.price,
        "stop": stop,
        "target": target,
        "stop_pips": stop_pips,
        "lots": round(lots, 2),
        "risk_money": round(risk_money, 2),
        "still_open": still_open,
        "digits": inst.digits,
    }


def run_alert(session_name: str, symbol: str | None, account: float, risk_pct: float, interval: int):
    session = SESSIONS[session_name]
    if symbol:
        session = session.model_copy(update={"symbol": symbol})

    inst = instrument(session.symbol)
    print(f"\n{'='*60}")
    print(f"  Trendflow Alert – {session.name}session {session.symbol}")
    print(f"  Konto: {account:,.0f}€  |  Risiko: {risk_pct}%  |  Check alle {interval}s")
    print(f"  Spanne: {session.range_start:%H:%M}–{session.range_end:%H:%M}")
    print(f"  Entry:  {session.entry_start:%H:%M}–{session.entry_end:%H:%M}")
    print(f"  Flat:   {session.flat_at:%H:%M}")
    print(f"{'='*60}\n")

    last_status = None
    entry_notified = False

    while True:
        try:
            now_str = pd.Timestamp.now(tz="Europe/Berlin").strftime("%H:%M:%S")
            m1 = fetch_m1(session.symbol)
            m5 = to_m5(m1)
            result = check_session(m5, session, account, risk_pct)

            status = result["status"]
            print(f"[{now_str}] {result['text']}", end="")

            # Status-Änderung → Benachrichtigung
            if status != last_status:
                if status == "waiting_breakout":
                    lvl = result.get("levels", {})
                    notify_status(
                        f"Spanne fertig ({lvl.get('width', '?')} Pips). "
                        f"Long > {lvl.get('long', 0):.{inst.digits}f}, Short < {lvl.get('short', 0):.{inst.digits}f}",
                        session.symbol,
                    )
                elif status == "filtered":
                    notify_status(result["text"], session.symbol)
                elif status == "no_breakout":
                    notify_status("Kein Ausbruch – heute kein Trade.", session.symbol)

            # Entry → einmalige Benachrichtigung
            if status == "entry" and not entry_notified:
                notify_entry(
                    result["direction"], result["entry_price"], result["stop"],
                    result["target"], result["stop_pips"], result["lots"],
                    result["risk_money"], session.symbol, result["digits"],
                )
                entry_notified = True
                print(f"  → 🔔 ENTRY ALERT GESENDET", end="")

            # Zonen-Info bei Warten auf Ausbruch
            if status == "waiting_breakout" and not entry_notified:
                obs = detect_order_blocks(m5, max_blocks=3)
                fresh_obs = [ob for ob in obs if not ob.mitigated]
                if fresh_obs:
                    print(f"  | {len(fresh_obs)} frische OBs", end="")

            print()  # Zeilenumbruch
            last_status = status

            # Session vorbei? Dann beenden
            now_t = pd.Timestamp.now(tz="Europe/Berlin").time()
            if now_t > session.flat_at:
                print(f"\n⏹ Session beendet ({session.flat_at:%H:%M} vorbei).")
                break

        except Exception as e:
            print(f"[{pd.Timestamp.now(tz='Europe/Berlin').strftime('%H:%M:%S')}] Fehler: {e}")

        clock.sleep(interval)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Trendflow Alert – macOS Trading-Benachrichtigungen")
    parser.add_argument("--session", default="morgen", choices=SESSIONS.keys(),
                        help="Session: morgen (09:00–11:30) oder abend (18:00–22:00)")
    parser.add_argument("--symbol", default=None, help="Symbol überschreiben (z.B. GBPUSD)")
    parser.add_argument("--account", type=float, default=10_000, help="Kontogröße in € (default: 10000)")
    parser.add_argument("--risk", type=float, default=0.5, help="Risiko pro Trade in %% (default: 0.5)")
    parser.add_argument("--interval", type=int, default=30, help="Check-Intervall in Sekunden (default: 30)")
    args = parser.parse_args()

    run_alert(args.session, args.symbol, args.account, args.risk, args.interval)
