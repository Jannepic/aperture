"""Optionale Prüfung gegen die Regeln einer Prop-Firm-Challenge (z. B. FTMO).

Aperture funktioniert auch ohne dieses Modul – dann gibt es nur den RiskReport aus risk.py.
Neue Prop-Firmen brauchen nur einen neuen Eintrag in PRESETS, keinen neuen Code.
"""

from datetime import date
from statistics import median
from typing import Literal

from pydantic import BaseModel

from domain.backtest import Trade
from domain.risk import DailyBalance, apply_risk
from domain.strategy import RiskLimits

Status = Literal["passed", "failed", "paused", "open"]
# passed = bestanden · failed = Regel der Prop-Firm verletzt
# paused = eigene Drawdown-Pause hat das Handeln gestoppt · open = Datenende erreicht, noch kein Ergebnis


class ChallengePhase(BaseModel):
    """Regeln einer Phase. Alle Prozentwerte beziehen sich auf das Startkapital."""

    name: str
    profit_target_pct: float
    max_daily_loss_pct: float  # vom Stand zu Tagesbeginn darf höchstens so viel verloren werden
    max_loss_pct: float
    max_loss_type: Literal["static", "trailing"] = "static"  # trailing: Grenze wandert mit dem höchsten Tagesschluss mit
    min_trading_days: int = 0
    best_day_max_share: float | None = None  # z. B. 0.5: bester Tag ≤ 50 % des Gewinns aller Plustage


FTMO_2_STEP = [
    ChallengePhase(name="FTMO Challenge", profit_target_pct=10, max_daily_loss_pct=5, max_loss_pct=10, min_trading_days=4),
    ChallengePhase(name="FTMO Verification", profit_target_pct=5, max_daily_loss_pct=5, max_loss_pct=10, min_trading_days=4),
]
FTMO_1_STEP = [
    ChallengePhase(name="FTMO 1-Step", profit_target_pct=10, max_daily_loss_pct=3, max_loss_pct=10,
                   max_loss_type="trailing", min_trading_days=4, best_day_max_share=0.5),
]
PRESETS: dict[str, list[ChallengePhase]] = {"ftmo_2step": FTMO_2_STEP, "ftmo_1step": FTMO_1_STEP}


class PhaseResult(BaseModel):
    phase: str
    status: Status
    reason: str | None = None  # bei failed/paused: welche Regel, mit Zahlen
    start_date: date
    end_date: date | None = None
    trading_days: int
    profit_pct: float


class ChallengeAttempt(BaseModel):
    """Ein kompletter Versuch mit Start an einem bestimmten Datum."""

    start_date: date
    status: Status
    phases: list[PhaseResult]
    calendar_days: int | None = None  # Start bis Ende (bei passed/failed/paused)


class ChallengeReport(BaseModel):
    preset: str
    start_balance: float
    attempts: list[ChallengeAttempt]
    n_passed: int
    n_failed: int
    n_paused: int
    n_open: int
    pass_rate: float  # bestanden / abgeschlossene Versuche (ohne "open")
    median_days_to_pass: float | None
    outcome_reasons: dict[str, int]  # z. B. {"Max. Verlust": 30, "Eigene Drawdown-Pause": 12}


def check_phase(
    trades: list[Trade],
    limits: RiskLimits,
    phase: ChallengePhase,
    start_date: date,
    start_balance: float,
) -> PhaseResult:
    """Eine Phase ab start_date durchspielen – Tag für Tag gegen die Regeln der Prop-Firm."""
    report = apply_risk([t for t in trades if t.date >= start_date], limits, start_balance, stop_when_paused=True)

    target = start_balance * (1 + phase.profit_target_pct / 100)
    loss_floor = start_balance * (1 - phase.max_loss_pct / 100)
    highest_close = start_balance
    positive_days: list[float] = []
    trading_days = 0

    def result(status: Status, day: DailyBalance | None, reason: str | None = None) -> PhaseResult:
        balance = day.end if day else start_balance
        return PhaseResult(
            phase=phase.name, status=status, reason=reason, start_date=start_date,
            end_date=day.date if day else None, trading_days=trading_days,
            profit_pct=round((balance / start_balance - 1) * 100, 2),
        )

    day: DailyBalance | None = None
    for day in report.daily:
        trading_days += 1

        # 1. Tagesverlust: tiefster Stand des Tages vs. Stand zu Tagesbeginn
        daily_limit = day.start - start_balance * phase.max_daily_loss_pct / 100
        if day.low < daily_limit:
            loss = (day.start - day.low) / start_balance * 100
            return result("failed", day, f"Max. Tagesverlust: −{loss:.2f} % (erlaubt {phase.max_daily_loss_pct} %)")

        # 2. Gesamtverlust (statisch oder mitlaufend ab dem höchsten Tagesschluss)
        if phase.max_loss_type == "trailing":
            loss_floor = max(loss_floor, highest_close - start_balance * phase.max_loss_pct / 100)
        if day.low < loss_floor:
            return result("failed", day, f"Max. Verlust: Konto unter {loss_floor:,.0f} $")

        highest_close = max(highest_close, day.end)
        if day.end > day.start:
            positive_days.append(day.end - day.start)

        # 3. Ziel erreicht + genug Handelstage (+ ggf. Best-Day-Regel) → bestanden
        if day.end >= target and trading_days >= phase.min_trading_days:
            if phase.best_day_max_share is None or max(positive_days) <= phase.best_day_max_share * sum(positive_days):
                return result("passed", day)
            # Best-Day-Regel nicht erfüllt → kein Verstoß, es muss nur weiter gehandelt werden

    # Keine Entscheidung: entweder hat die eigene Drawdown-Pause gestoppt oder die Daten sind zu Ende
    if report.paused_on is not None:
        return result("paused", day, f"Eigene Drawdown-Pause ({limits.max_drawdown_pause_pct} %) am {report.paused_on}")
    return result("open", day)


def simulate_challenges(
    trades: list[Trade],
    limits: RiskLimits,
    preset: str = "ftmo_2step",
    start_balance: float = 100_000,
) -> ChallengeReport:
    """In jedem Monat des Testzeitraums eine neue Challenge starten und alle Phasen durchspielen."""
    phases = PRESETS[preset]
    if not trades:
        raise ValueError("Keine Trades – nichts zu prüfen")

    first, last = trades[0].date, trades[-1].date
    starts = [date(y, m, 1) for y in range(first.year, last.year + 1) for m in range(1, 13)
              if date(first.year, first.month, 1) <= date(y, m, 1) <= last]

    attempts: list[ChallengeAttempt] = []
    for start in starts:
        results: list[PhaseResult] = []
        phase_start = start
        for phase in phases:
            res = check_phase(trades, limits, phase, phase_start, start_balance)
            results.append(res)
            if res.status != "passed":
                break
            # Nächste Phase startet am Tag nach dem Bestehen – mit frischem Konto
            phase_start = date.fromordinal(res.end_date.toordinal() + 1)

        last_result = results[-1]
        status = "passed" if all(r.status == "passed" for r in results) and len(results) == len(phases) else last_result.status
        days = (last_result.end_date - start).days if last_result.end_date and status != "open" else None
        attempts.append(ChallengeAttempt(start_date=start, status=status, phases=results, calendar_days=days))

    def count(s: Status) -> int:
        return sum(1 for a in attempts if a.status == s)

    reasons: dict[str, int] = {}
    for a in attempts:
        if a.status in ("failed", "paused"):
            key = (a.phases[-1].reason or "").split(":")[0].split(" (")[0]
            reasons[key] = reasons.get(key, 0) + 1

    decided = count("passed") + count("failed") + count("paused")
    pass_days = [a.calendar_days for a in attempts if a.status == "passed" and a.calendar_days is not None]

    return ChallengeReport(
        preset=preset,
        start_balance=start_balance,
        attempts=attempts,
        n_passed=count("passed"),
        n_failed=count("failed"),
        n_paused=count("paused"),
        n_open=count("open"),
        pass_rate=round(count("passed") / decided, 3) if decided else 0.0,
        median_days_to_pass=median(pass_days) if pass_days else None,
        outcome_reasons=reasons,
    )


if __name__ == "__main__":
    from domain.backtest import run_backtest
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
    trades = run_backtest({"GBPUSD": load_candles("GBPUSD", list(range(2016, 2026)))}, spec).trades

    for preset in PRESETS:
        rep = simulate_challenges(trades, spec.risk, preset)
        print(f"\n{preset}: {len(rep.attempts)} Starts → bestanden {rep.n_passed}, gescheitert {rep.n_failed}, "
              f"Pause {rep.n_paused}, offen {rep.n_open} → Quote {rep.pass_rate:.0%}, "
              f"Median {rep.median_days_to_pass} Tage")
        print("  Gründe:", rep.outcome_reasons)
        for a in rep.attempts[:3]:
            print(f"  Start {a.start_date}: {a.status}", [f"{p.phase}: {p.status} ({p.profit_pct:+.1f} %) {p.reason or ''}" for p in a.phases])
