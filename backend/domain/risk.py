from datetime import date
from typing import Literal

from pydantic import BaseModel

from domain.backtest import Trade
from domain.instruments import instrument
from domain.strategy import RiskLimits

LOT_SIZE = 100_000


def pip_value_usd(symbol: str, price: float) -> float:
    """Wert einer Einheit (Pip/Cent/Punkt) pro Lot in USD – aus domain/instruments.py."""
    inst = instrument(symbol)
    if inst.pip_value_usd is not None:
        return inst.pip_value_usd
    return LOT_SIZE * inst.pip / price  # USD/JPY: Pip-Wert in Yen → in USD umrechnen


class ExecutedTrade(BaseModel):
    trade: Trade  # der ursprüngliche Trade (Ergebnis in R)
    risk_pct: float  # riskierter Anteil vom Konto, z. B. 0.5
    risk_usd: float  # = 1 R in Dollar
    lots: float  # Positionsgröße
    pnl_usd: float  # Gewinn/Verlust = r_multiple × risk_usd
    balance_before: float
    balance_after: float


class BlockedTrade(BaseModel):
    trade: Trade
    reason: Literal["daily_stop", "drawdown_pause", "max_trades"]

class DailyBalance(BaseModel):
    date: date
    start: float  # Kontostand zu Tagesbeginn
    end: float  # Kontostand zu Tagesende
    low: float  # tiefster Stand nach geschlossenen Trades an diesem Tag
    trades: int


class RiskReport(BaseModel):
    start_balance: float
    end_balance: float
    return_pct: float
    max_drawdown_pct: float  # größter Rückgang vom bisherigen Höchststand, in %
    executed: list[ExecutedTrade]
    blocked: list[BlockedTrade]
    block_reasons: dict[str, int]
    paused_on: date | None  # Tag, an dem die Drawdown-Pause ausgelöst wurde
    daily: list[DailyBalance]


def apply_risk(
    trades: list[Trade],
    limits: RiskLimits,
    start_balance: float = 100_000,
    stop_when_paused: bool = False,
) -> RiskReport:
    balance = peak = start_balance
    max_dd_pct = 0.0
    pause_level = start_balance * (1 - limits.max_drawdown_pause_pct / 100)
    paused_on: date | None = None

    executed: list[ExecutedTrade] = []
    blocked: list[BlockedTrade] = []
    daily: dict[date, DailyBalance] = {}
    trades_per_session: dict[tuple[date, str], int] = {}

    for t in sorted(trades, key=lambda t: t.entry_time):
        if t.date not in daily:
            daily[t.date] = DailyBalance(date=t.date, start=balance, end=balance, low=balance, trades=0)
        today = daily[t.date]

        if paused_on is not None:
            if stop_when_paused:
                break
            blocked.append(BlockedTrade(trade=t, reason="drawdown_pause"))
            continue
        if today.start - today.end >= today.start * limits.daily_stop_pct / 100:
            blocked.append(BlockedTrade(trade=t, reason="daily_stop"))
            continue
        key = (t.date, t.session)
        if trades_per_session.get(key, 0) >= limits.max_trades_per_session:
            blocked.append(BlockedTrade(trade=t, reason="max_trades"))
            continue

        risk_usd = balance * limits.risk_per_trade_pct / 100
        lots = risk_usd / (t.stop_pips * pip_value_usd(t.symbol, t.entry_price))
        pnl = t.r_multiple * risk_usd
        executed.append(ExecutedTrade(
            trade=t, risk_pct=limits.risk_per_trade_pct, risk_usd=round(risk_usd, 2), lots=round(lots, 2),
            pnl_usd=round(pnl, 2), balance_before=round(balance, 2), balance_after=round(balance + pnl, 2),
        ))
        balance += pnl
        trades_per_session[key] = trades_per_session.get(key, 0) + 1

        today.end = balance
        today.low = min(today.low, balance)
        today.trades += 1
        peak = max(peak, balance)
        max_dd_pct = max(max_dd_pct, (peak - balance) / peak * 100)

        if balance <= pause_level:
            paused_on = t.date

    block_reasons: dict[str, int] = {}
    for b in blocked:
        block_reasons[b.reason] = block_reasons.get(b.reason, 0) + 1

    return RiskReport(
        start_balance=start_balance,
        end_balance=round(balance, 2),
        return_pct=round((balance / start_balance - 1) * 100, 2),
        max_drawdown_pct=round(max_dd_pct, 2),
        executed=executed,
        blocked=blocked,
        block_reasons=block_reasons,
        paused_on=paused_on,
        daily=[d for d in daily.values() if d.trades > 0],
    )


if __name__ == "__main__":
    from domain.backtest import run_backtest
    from domain.strategy import RiskLimits, StrategySpec
    from services.market_data import load_candles

    print("GBPUSD 1 Pip/Lot:", pip_value_usd("GBPUSD", 1.27), "USD")
    print("USDJPY 1 Pip/Lot bei 158:", round(pip_value_usd("USDJPY", 158), 2), "USD")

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
    result = run_backtest({"GBPUSD": load_candles("GBPUSD", list(range(2016, 2026)))}, spec)

    for label, limits in [
        ("Deine Limits (Pause bei 6 %)", spec.risk),
        ("Pause erst bei 10 % (zum Vergleich)", RiskLimits(**{**spec.risk.model_dump(), "max_drawdown_pause_pct": 10})),
    ]:
        rep = apply_risk(result.trades, limits)
        print(f"\n{label}:")
        print(f"  Start {rep.start_balance:,.0f} $ → Ende {rep.end_balance:,.0f} $ ({rep.return_pct:+.1f} %), "
              f"max. Drawdown {rep.max_drawdown_pct:.1f} %")
        print(f"  ausgeführt {len(rep.executed)}, blockiert {rep.block_reasons}, Pause ab {rep.paused_on}")
        e = rep.executed[0]
        print(f"  erster Trade: {e.trade.date} Risiko {e.risk_usd} $ = {e.lots} Lots, "
              f"{e.trade.r_multiple:+.2f} R → {e.pnl_usd:+.0f} $")
