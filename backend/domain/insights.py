"""Backtest-Lauf → verdichtete Kennzahlen, die ein LLM lesen kann (Backtest-Erklärer, später Research-Agent).

Warum verdichten statt alle Trades schicken: kürzer und billiger, LLMs rechnen schlecht (die Zahlen rechnet der Code),
und jede Zahl in der LLM-Antwort lässt sich gegen diese Kennzahlen prüfen (Grounding).
"""

import math
from collections.abc import Callable, Iterable
from datetime import date

from pydantic import AliasChoices, BaseModel, Field

MIN_RELIABLE = 30  # unter so vielen Trades ist eine Gruppe nur eine Anekdote
NOTABLE_T = 2.0  # |t| ab hier gilt ein Ø R als „auffällig“ verschieden von 0 (grob ~95 %)

WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
STOP_BUCKETS = [(0, 15, "< 15"), (15, 20, "15–20"), (20, 25, "20–25"), (25, 30, "25–30"), (30, math.inf, "≥ 30")]


class InsightTrade(BaseModel):
    """Das Minimum, das wir pro Trade brauchen – passt auf `Trade` (r_multiple) und auf gespeicherte Läufe (r)."""

    date: date
    session: str
    direction: str
    exit_reason: str
    stop_pips: float
    r: float = Field(validation_alias=AliasChoices("r", "r_multiple"))


class GroupStat(BaseModel):
    label: str
    n: int
    win_rate: float  # Anteil Trades mit R > 0
    avg_r: float
    total_r: float
    t_stat: float | None  # Ø R / Standardfehler – wie deutlich weicht Ø R von 0 ab? None bei zu wenig Daten
    reliable: bool  # n >= MIN_RELIABLE


class Notable(BaseModel):
    dimension: str  # z. B. "weekday"
    label: str  # z. B. "Fr"
    n: int
    avg_r: float
    t_stat: float


class BacktestInsights(BaseModel):
    overall: GroupStat
    max_drawdown_r: float
    longest_losing_streak: int
    profitable_years: str  # z. B. "4 von 10"
    by_year: list[GroupStat]
    by_weekday: list[GroupStat]
    by_direction: list[GroupStat]
    by_exit_reason: list[GroupStat]
    by_session: list[GroupStat]
    by_stop_pips: list[GroupStat]
    notable: list[Notable]  # Gruppen mit genug Trades und |t| >= NOTABLE_T
    groups_tested: int  # wie viele Gruppen verglichen wurden – je mehr, desto eher ist ein „Treffer“ Zufall


def group_stat(label: str, rs: list[float]) -> GroupStat:
    n = len(rs)
    avg = sum(rs) / n if n else 0.0
    t = None
    if n >= 2:
        std = math.sqrt(sum((x - avg) ** 2 for x in rs) / (n - 1))
        if std > 0:
            t = round(avg / (std / math.sqrt(n)), 2)
    return GroupStat(
        label=label,
        n=n,
        win_rate=round(sum(1 for x in rs if x > 0) / n, 3) if n else 0.0,
        avg_r=round(avg, 3),
        total_r=round(sum(rs), 2),
        t_stat=t,
        reliable=n >= MIN_RELIABLE,
    )


def group_by(trades: list[InsightTrade], key: Callable[[InsightTrade], str], order: list[str] | None = None) -> list[GroupStat]:
    groups: dict[str, list[float]] = {}
    for t in trades:
        groups.setdefault(key(t), []).append(t.r)
    labels = [o for o in order if o in groups] if order else sorted(groups)
    return [group_stat(label, groups[label]) for label in labels]


def stop_bucket(pips: float) -> str:
    return next(label for low, high, label in STOP_BUCKETS if low <= pips < high)


def build_insights(trades: Iterable[InsightTrade | dict]) -> BacktestInsights:
    """Nimmt `Trade`-Dumps oder gespeicherte Trade-Zeilen (dicts) und verdichtet sie."""
    rows = sorted(
        (t if isinstance(t, InsightTrade) else InsightTrade.model_validate(t) for t in trades),
        key=lambda t: t.date,
    )
    rs = [t.r for t in rows]

    # Drawdown und längste Verlustserie entlang der zeitlichen Reihenfolge
    equity = peak = max_dd = 0.0
    streak = longest = 0
    for x in rs:
        equity += x
        peak = max(peak, equity)
        max_dd = max(max_dd, peak - equity)
        streak = streak + 1 if x < 0 else 0
        longest = max(longest, streak)

    dims = {
        "year": group_by(rows, lambda t: str(t.date.year)),
        "weekday": group_by(rows, lambda t: WEEKDAYS[t.date.weekday()], WEEKDAYS),
        "direction": group_by(rows, lambda t: t.direction, ["long", "short"]),
        "exit_reason": group_by(rows, lambda t: t.exit_reason, ["target", "stop", "breakeven", "time"]),
        "session": group_by(rows, lambda t: t.session),
        "stop_pips": group_by(rows, lambda t: stop_bucket(t.stop_pips), [label for *_, label in STOP_BUCKETS]),
    }
    # Ausstiegsgrund ist kein „Filter“ (man kennt ihn erst hinterher) → nicht als auffällige Gruppe werten;
    # Dimensionen mit nur einer Gruppe (z. B. eine einzige Sitzung) sind einfach „alle Trades“
    candidates = [(dim, g) for dim, gs in dims.items() if dim != "exit_reason" and len(gs) > 1 for g in gs]
    notable = [
        Notable(dimension=dim, label=g.label, n=g.n, avg_r=g.avg_r, t_stat=g.t_stat)
        for dim, g in candidates
        if g.reliable and g.t_stat is not None and abs(g.t_stat) >= NOTABLE_T
    ]

    years = dims["year"]
    return BacktestInsights(
        overall=group_stat("alle", rs),
        max_drawdown_r=round(max_dd, 2),
        longest_losing_streak=longest,
        profitable_years=f"{sum(1 for y in years if y.total_r > 0)} von {len(years)}",
        by_year=years,
        by_weekday=dims["weekday"],
        by_direction=dims["direction"],
        by_exit_reason=dims["exit_reason"],
        by_session=dims["session"],
        by_stop_pips=dims["stop_pips"],
        notable=notable,
        groups_tested=len(candidates),
    )


if __name__ == "__main__":
    from domain.backtest import run_backtest
    from domain.strategy import StrategySpec
    from services.market_data import load_candles

    spec = StrategySpec.model_validate({
        "name": "A1 GBPUSD",
        "risk": {"risk_per_trade_pct": 0.5, "daily_stop_pct": 1.5, "max_drawdown_pause_pct": 6, "max_trades_per_session": 1},
        "sessions": [{
            "name": "Morgen", "symbol": "GBPUSD",
            "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
            "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
            "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
        }],
    })
    years = list(range(2016, 2026))
    bt = run_backtest({"GBPUSD": load_candles("GBPUSD", years)}, spec, cost_pips=1.0)
    insights = build_insights(t.model_dump() for t in bt.trades)
    print(insights.model_dump_json(indent=1))
