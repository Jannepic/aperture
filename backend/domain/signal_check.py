"""Signal-Prüfer: Ist ein Copy-Trading-Anbieter gut – oder hatte er Glück / fährt er ein gefährliches System?

Eingabe: die geschlossenen Trades des Anbieters (aus seinem CSV-Export, siehe services/signal_import.py).
Ausgabe: Kennzahlen, Monats- und Kontokurve, Warnsignale (Martingale, Grid, Klumpen, fehlende Stops …),
Monte-Carlo-Simulation und ein Ampel-Urteil mit Begründungen.
Reines Python (pandas/numpy) – kennt weder HTTP noch Dateien.
"""

import math
from datetime import datetime
from typing import Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel

Level = Literal["red", "amber", "green"]


class ProviderTrade(BaseModel):
    close_time: datetime
    profit: float  # Netto in Kontowährung (inkl. Kommission/Swap, falls vorhanden)
    open_time: datetime | None = None
    symbol: str | None = None
    direction: Literal["long", "short"] | None = None
    volume: float | None = None  # Lots
    has_sl: bool | None = None


class Finding(BaseModel):
    level: Level
    title: str
    text: str


class SignalReport(BaseModel):
    n: int
    first: datetime
    last: datetime
    months: float
    start_balance: float | None
    total: float
    return_pct: float | None
    win_rate: float
    avg_win: float
    avg_loss: float
    payoff: float | None  # Ø Gewinn / Ø Verlust
    profit_factor: float | None
    expectancy: float  # Ø pro Trade
    t_stat: float | None
    luck_probability: float | None  # grob: Wahrscheinlichkeit, so ein Ergebnis ohne echten Vorteil zu sehen
    max_dd: float
    max_dd_pct: float | None
    longest_losing_streak: int
    worst_losing_run: float  # größte Summe einer Verlustserie
    profitable_months: str
    best5_share: float | None  # Anteil des Gesamtgewinns aus den 5 besten Trades
    martingale: dict | None
    grid: dict | None
    no_sl_share: float | None
    monte_carlo: dict
    equity: list[dict]
    monthly: list[dict]
    findings: list[Finding]
    verdict: Level
    verdict_text: str


def _max_drawdown(equity: np.ndarray, start: float) -> tuple[float, float]:
    """(größter Rückgang in Geld, in % vom bisherigen Höchststand)."""
    curve = np.concatenate([[start], start + np.cumsum(equity)])
    peak = np.maximum.accumulate(curve)
    dd = peak - curve
    i = int(dd.argmax())
    pct = float(dd[i] / peak[i] * 100) if peak[i] > 0 else 0.0
    return float(dd.max()), pct


def _streaks(profits: np.ndarray) -> tuple[int, float]:
    longest = run = 0
    worst = cur = 0.0
    for p in profits:
        if p < 0:
            run += 1
            cur += p
            longest = max(longest, run)
            worst = min(worst, cur)
        else:
            run, cur = 0, 0.0
    return longest, worst


def _martingale(df: pd.DataFrame) -> dict | None:
    """Wird die Positionsgröße nach einem Verlust größer? (Typisch für Martingale/„Verdoppeln“.)"""
    if df["volume"].isna().all() or len(df) < 20:
        return None
    v = df["volume"].to_numpy(dtype=float)
    prev_loss = (df["profit"].shift(1) < 0).to_numpy()[1:]
    nxt = v[1:]
    after_loss, after_win = nxt[prev_loss], nxt[~prev_loss]
    if len(after_loss) < 5 or len(after_win) < 5:
        return None
    ratio = float(np.nanmean(after_loss) / np.nanmean(after_win)) if np.nanmean(after_win) > 0 else None
    # Stufen: wie oft ist die nächste Größe ≥ 1,5× der vorherigen, direkt nach einem Verlust?
    jumps = float(np.mean(nxt[prev_loss] >= 1.5 * v[:-1][prev_loss])) if prev_loss.any() else 0.0
    return {
        "lots_after_loss": round(float(np.nanmean(after_loss)), 3),
        "lots_after_win": round(float(np.nanmean(after_win)), 3),
        "ratio": round(ratio, 2) if ratio else None,
        "jump_share": round(jumps, 3),
        "max_lots": round(float(np.nanmax(v)), 3),
        "min_lots": round(float(np.nanmin(v)), 3),
        "flag": bool((ratio and ratio >= 1.3) or jumps >= 0.3),
    }


def _grid(df: pd.DataFrame) -> dict | None:
    """Wie viele Positionen waren gleichzeitig offen? Viele gleichzeitige Positionen im selben Markt = Grid-System."""
    if df["open_time"].isna().all():
        return None
    events = []
    for _, r in df.dropna(subset=["open_time"]).iterrows():
        key = r["symbol"] or "?"
        events += [(r["open_time"], 1, key), (r["close_time"], -1, key)]
    events.sort(key=lambda e: (e[0], e[1]))  # bei gleicher Zeit erst schließen
    open_by: dict[str, int] = {}
    max_same = max_total = total = 0
    for _, delta, key in events:
        open_by[key] = open_by.get(key, 0) + delta
        total += delta
        max_same = max(max_same, open_by[key])
        max_total = max(max_total, total)
    return {"max_same_symbol": max_same, "max_total": max_total, "flag": max_same >= 5}


def _monte_carlo(profits: np.ndarray, start: float, sims: int = 2000, seed: int = 7) -> dict:
    """1) Reihenfolge mischen → wie tief kann der Drawdown mit DENSELBEN Trades werden?
    2) Trades mit Zurücklegen ziehen → Spannbreite des Endergebnisses, Chance auf Verlust."""
    rng = np.random.default_rng(seed)
    dds, finals = [], []
    for _ in range(sims):
        shuffled = rng.permutation(profits)
        dds.append(_max_drawdown(shuffled, start)[1 if start > 0 else 0])
        finals.append(rng.choice(profits, size=len(profits), replace=True).sum())
    dds_a, finals_a = np.array(dds), np.array(finals)
    return {
        "dd_median": round(float(np.median(dds_a)), 2),
        "dd_p95": round(float(np.percentile(dds_a, 95)), 2),
        "dd_unit": "%" if start > 0 else "Geld",
        "final_p5": round(float(np.percentile(finals_a, 5)), 2),
        "final_median": round(float(np.median(finals_a)), 2),
        "final_p95": round(float(np.percentile(finals_a, 95)), 2),
        "loss_probability": round(float(np.mean(finals_a < 0)), 3),
        "histogram": np.histogram(finals_a, bins=30)[0].tolist(),
        "histogram_edges": [round(float(x), 2) for x in np.histogram(finals_a, bins=30)[1]],
    }


def check_provider(trades: list[ProviderTrade], start_balance: float | None = None) -> SignalReport:
    if len(trades) < 10:
        raise ValueError("Mindestens 10 geschlossene Trades nötig")
    df = pd.DataFrame([t.model_dump() for t in trades]).sort_values("close_time").reset_index(drop=True)
    profits = df["profit"].to_numpy(dtype=float)
    n = len(profits)
    start = float(start_balance) if start_balance else 0.0
    first, last = df["close_time"].iloc[0], df["close_time"].iloc[-1]
    months = max((last - first).days / 30.44, 0.1)

    wins, losses = profits[profits > 0], profits[profits < 0]
    avg = float(profits.mean())
    std = float(profits.std(ddof=1)) if n > 1 else 0.0
    t = avg / (std / math.sqrt(n)) if std > 0 else None
    luck = 0.5 * math.erfc(t / math.sqrt(2)) if t is not None else None  # einseitig: P(so gut ohne Vorteil)
    max_dd, max_dd_pct = _max_drawdown(profits, start)
    longest, worst_run = _streaks(profits)

    m = df.set_index("close_time")["profit"].resample("ME").sum()
    monthly = [{"month": i.strftime("%Y-%m"), "profit": round(float(v), 2),
                "pct": round(float(v / start * 100), 2) if start else None} for i, v in m.items()]
    prof_months = int((m > 0).sum())

    total = float(profits.sum())
    best5 = float(np.sort(profits)[-5:].sum() / total) if total > 0 else None
    mart, grid = _martingale(df), _grid(df)
    no_sl = float((df["has_sl"] == False).mean()) if df["has_sl"].notna().any() else None  # noqa: E712
    mc = _monte_carlo(profits, start)

    # ---- Warnsignale + Urteil ----
    f: list[Finding] = []
    if mart and mart["flag"]:
        f.append(Finding(level="red", title="Martingale-Verdacht",
                         text=f"Nach Verlusten ist die Positionsgröße im Schnitt {mart['ratio']}× so groß wie nach Gewinnen "
                              f"({round(mart['jump_share'] * 100)} % Sprünge ≥ 1,5×). Solche Systeme sehen lange gut aus und "
                              "verlieren dann auf einmal sehr viel."))
    if grid and grid["flag"]:
        f.append(Finding(level="red", title="Grid-System",
                         text=f"Bis zu {grid['max_same_symbol']} Positionen gleichzeitig im selben Markt. Grids sammeln "
                              "kleine Gewinne und tragen dabei ein großes verstecktes Risiko."))
    if wins.size and losses.size and n >= 30:
        payoff = wins.mean() / -losses.mean()
        if len(wins) / n >= 0.75 and payoff < 0.4:
            f.append(Finding(level="red", title="Viele kleine Gewinne, wenige große Verluste",
                             text=f"{round(len(wins) / n * 100)} % Gewinner, aber ein Ø-Verlust ist {round(1 / payoff, 1)}× so groß "
                                  "wie ein Ø-Gewinn. Ein paar Ausreißer können alles zunichtemachen."))
    if no_sl is not None and no_sl > 0.5:
        f.append(Finding(level="amber", title="Oft ohne Stop-Loss",
                         text=f"{round(no_sl * 100)} % der Trades hatten keinen Stop. Das Risiko pro Trade ist nicht begrenzt."))
    if n < 100:
        f.append(Finding(level="amber", title="Wenige Trades",
                         text=f"Nur {n} Trades – zu wenig, um Können von Glück sicher zu unterscheiden (Faustregel: ≥ 200)."))
    if months < 18:
        f.append(Finding(level="amber", title="Kurze Historie",
                         text=f"Nur {months:.0f} Monate. Viele Systeme überleben die ersten 1–2 Jahre und scheitern dann am ersten anderen Marktumfeld."))
    if best5 is not None and best5 > 0.5:
        f.append(Finding(level="amber", title="Gewinn hängt an wenigen Trades",
                         text=f"{round(best5 * 100)} % des Gesamtgewinns stammen aus den 5 besten Trades."))
    if t is None or t < 1:
        f.append(Finding(level="red", title="Kein messbarer Vorteil",
                         text="Das Ergebnis ist nicht von Zufall zu unterscheiden (t-Wert < 1)."))
    elif t < 2:
        f.append(Finding(level="amber", title="Vorteil unsicher",
                         text=f"t-Wert {t:.2f}: positiv, aber noch gut mit Glück erklärbar (ab ~2 wird es überzeugend)."))
    else:
        f.append(Finding(level="green", title="Messbarer Vorteil",
                         text=f"t-Wert {t:.2f}: Ein Ergebnis wie dieses wäre ohne echten Vorteil unwahrscheinlich "
                              f"(≈ {luck * 100:.1f} %). Achtung: Wer aus vielen Anbietern den besten auswählt, findet solche Werte auch zufällig."))
    if m.size >= 6:
        share = prof_months / m.size
        if share >= 0.65:
            f.append(Finding(level="green", title="Gleichmäßig", text=f"{prof_months} von {m.size} Monaten im Plus."))
        elif share < 0.5:
            f.append(Finding(level="amber", title="Unregelmäßig", text=f"Nur {prof_months} von {m.size} Monaten im Plus."))
    if start and mc["dd_p95"] >= 30:
        f.append(Finding(level="amber", title="Hoher möglicher Rückgang",
                         text=f"Mit denselben Trades in anderer Reihenfolge wäre in 5 % der Fälle ein Rückgang von "
                              f"{mc['dd_p95']:.0f} % passiert (tatsächlich: {max_dd_pct:.0f} %)."))

    reds = sum(x.level == "red" for x in f)
    ambers = sum(x.level == "amber" for x in f)
    if reds:
        verdict, text = "red", "Nicht kopieren – mindestens ein schweres Warnsignal."
    elif ambers or (t or 0) < 2:
        verdict, text = "amber", "Vorsicht – nicht eindeutig. Erst beobachten (Demo), dann mit kleinem Risiko."
    else:
        verdict, text = "green", "Statistisch überzeugend und ohne Warnsignale – trotzdem erst im Demo-Konto mitlaufen lassen."

    cum = np.cumsum(profits)
    step = max(1, n // 400)
    equity = [{"date": df["close_time"].iloc[i].isoformat(), "value": round(start + float(cum[i]), 2)} for i in range(0, n, step)]
    if equity[-1]["date"] != df["close_time"].iloc[-1].isoformat():
        equity.append({"date": df["close_time"].iloc[-1].isoformat(), "value": round(start + float(cum[-1]), 2)})

    return SignalReport(
        n=n, first=first, last=last, months=round(months, 1), start_balance=start or None,
        total=round(total, 2), return_pct=round(total / start * 100, 2) if start else None,
        win_rate=round(len(wins) / n, 3),
        avg_win=round(float(wins.mean()), 2) if wins.size else 0.0,
        avg_loss=round(float(losses.mean()), 2) if losses.size else 0.0,
        payoff=round(float(wins.mean() / -losses.mean()), 2) if wins.size and losses.size else None,
        profit_factor=round(float(wins.sum() / -losses.sum()), 2) if losses.size else None,
        expectancy=round(avg, 2), t_stat=round(t, 2) if t is not None else None,
        luck_probability=round(luck, 4) if luck is not None else None,
        max_dd=round(max_dd, 2), max_dd_pct=round(max_dd_pct, 2) if start else None,
        longest_losing_streak=longest, worst_losing_run=round(worst_run, 2),
        profitable_months=f"{prof_months} von {m.size}", best5_share=round(best5, 3) if best5 is not None else None,
        martingale=mart, grid=grid, no_sl_share=round(no_sl, 3) if no_sl is not None else None,
        monte_carlo=mc, equity=equity, monthly=monthly, findings=f, verdict=verdict, verdict_text=text,
    )
