"""Kompletter Backtest-Lauf: Daten laden → Backtest → Risk-Engine → (optional) Challenge.

Liegt in services/, weil hier Dateien gelesen werden (Kursdaten). Die eigentliche Logik steckt in domain/.
"""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from domain.backtest import run_backtest
from domain.challenge import PRESETS, simulate_challenges
from domain.insights import build_insights
from domain.risk import apply_risk
from domain.strategy import StrategySpec
from services.market_data import load_candles

Year = Annotated[int, Field(ge=2000, le=2025)]  # Zeitraum, für den Kursdaten vorliegen


class BacktestSettings(BaseModel):
    """Einstellungen eines Laufs – bewusst NICHT Teil der Strategie."""

    strategy_id: str
    years: list[Year] = Field(default_factory=lambda: list(range(2016, 2026)), min_length=1)
    start_balance: float = Field(default=100_000, gt=0)
    cost_pips: float | None = Field(default=None, ge=0, le=100)  # Spread + Kommission pro Trade; None = Standard je Markt
    challenge: Literal["ftmo_2step", "ftmo_1step"] | None = "ftmo_2step"  # None = ohne Prop-Firm


def run_full_backtest(spec: StrategySpec, settings: BacktestSettings) -> tuple[dict, dict]:
    """Gibt (summary, result) zurück: summary = Kennzahlen (klein), result = Details für Charts/Tabellen."""
    symbols = {s.symbol for s in spec.sessions}
    years = sorted(settings.years)
    # Filter brauchen Vorlauf (Ø Tagesspanne über 50 Tage) → ein Jahr davor mitladen, dort aber nicht handeln
    lead = any(s.filters for s in spec.sessions) and years[0] > 2000
    load_years = [years[0] - 1, *years] if lead else years
    candles = {symbol: load_candles(symbol, load_years) for symbol in symbols}

    bt = run_backtest(candles, spec, cost_pips=settings.cost_pips, start=date(years[0], 1, 1) if lead else None)
    risk = apply_risk(bt.trades, spec.risk, settings.start_balance)
    challenge = (
        simulate_challenges(bt.trades, spec.risk, settings.challenge, settings.start_balance)
        if settings.challenge and bt.trades
        else None
    )

    summary = {
        "period": {"from": min(settings.years), "to": max(settings.years)},
        "backtest": bt.model_dump(exclude={"trades", "skipped"}),
        "risk": risk.model_dump(mode="json", include={
            "start_balance", "end_balance", "return_pct", "max_drawdown_pct", "block_reasons", "paused_on",
        }) | {"executed": len(risk.executed)},
        "challenge": challenge.model_dump(exclude={"attempts"}) | {"phases": [p.name for p in PRESETS[settings.challenge]]}
        if challenge else None,
    }

    # Kurve der Strategie in R (alle Trades) und Kontostand in $ (nach Risk-Engine)
    equity_r, total = [], 0.0
    for t in bt.trades:
        total += t.r_multiple
        equity_r.append({"date": t.date.isoformat(), "r": round(total, 2)})

    pnl_by_trade = {e.trade.entry_time: e.pnl_usd for e in risk.executed}
    result = {
        "trades": [
            {
                "date": t.date.isoformat(), "session": t.session, "direction": t.direction,
                "entry_time": t.entry_time.strftime("%H:%M"), "exit_time": t.exit_time.strftime("%H:%M"),
                "entry_price": t.entry_price, "exit_price": t.exit_price, "stop_pips": t.stop_pips,
                "exit_reason": t.exit_reason, "r": t.r_multiple, "pnl_usd": pnl_by_trade.get(t.entry_time),
            }
            for t in bt.trades
        ],
        "equity_r": equity_r,
        "equity_usd": [{"date": d.date.isoformat(), "balance": round(d.end, 2)} for d in risk.daily],
        # verdichtete Kennzahlen + Zufalls-Check (t-Werte) – Grundlage für Karte und KI-Erklärung
        "insights": build_insights(t.model_dump() for t in bt.trades).model_dump() if bt.trades else None,
        "challenge_attempts": [
            {
                "start_date": a.start_date.isoformat(), "status": a.status, "days": a.calendar_days,
                "reason": a.phases[-1].reason, "profit_pct": a.phases[-1].profit_pct,
                "phases_passed": sum(1 for p in a.phases if p.status == "passed"),
            }
            for a in challenge.attempts
        ] if challenge else [],
    }
    return summary, result


if __name__ == "__main__":
    import json
    import time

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
    for run in (1, 2):
        t0 = time.time()
        summary, result = run_full_backtest(spec, BacktestSettings(strategy_id="test"))
        print(f"Lauf {run}: {time.time() - t0:.1f} s")
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    print("Größe result:", round(len(json.dumps(result)) / 1024), "KB")


def ensure_insights(result: dict | None) -> dict | None:
    """Ältere gespeicherte Läufe haben noch keine Insights → aus den gespeicherten Trades nachrechnen."""
    if result and "insights" not in result:
        trades = result.get("trades") or []
        result["insights"] = build_insights(trades).model_dump() if trades else None
    return result
