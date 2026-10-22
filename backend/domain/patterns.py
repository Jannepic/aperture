"""Muster-Explorer: Unter welchen Bedingungen laufen die Trades einer Sitzung besser oder schlechter als sonst?

Ablauf je Merkmal:
1. Gruppen bilden – Fünftel-Grenzen NUR auf den Entwicklungsdaten (dev) bestimmen (Wochentag/Monat: je Wert)
2. dev: Trades der Gruppe mit allen übrigen Trades vergleichen (Welch-t des Unterschieds)
3. Mehrfachtest-Korrektur (Benjamini-Hochberg) über alle Gruppen aller Merkmale
4. Dieselben festen Grenzen auf den Validierungsdaten (val) prüfen – zeigt der Unterschied in dieselbe Richtung?
Holdout-Daten werden hier nie angefasst.
"""

import math

import pandas as pd
from pydantic import BaseModel

from domain.features import FEATURES, PERIODS

MIN_N = 30  # kleinere Gruppen werden nicht getestet
MIN_N_VAL = 15  # darunter sagt val nichts
FDR_Q = 0.10  # Benjamini-Hochberg: höchstens ~10 % der „auffälligen“ Funde sollen Zufall sein
CONFIRM_T = 2.0
HINT_P = 0.05  # unkorrigiert auffällig → nur „Hinweis“
HOLDS_T = 1.0  # Hinweis „hält“, wenn val in dieselbe Richtung zeigt und |t| ≥ 1

WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr"]
MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"]
CATEGORICAL = {"feat_weekday": WEEKDAYS, "feat_month": MONTHS}


class PeriodStat(BaseModel):
    n: int
    avg_r: float
    win_rate: float
    rest_n: int
    rest_avg_r: float  # Ø R aller ÜBRIGEN Trades in diesem Zeitraum (= „ohne diese Tage“)
    t_diff: float | None  # wie deutlich unterscheidet sich die Gruppe vom Rest? (Welch-t)


class PatternBucket(BaseModel):
    label: str
    lo: float | None  # Grenzen für einen Filter-Baustein; None = offen (Kategorie: lo = hi = Wert)
    hi: float | None
    dev: PeriodStat
    val: PeriodStat | None
    p_dev: float | None
    significant: bool  # nach Mehrfachtest-Korrektur auffällig auf dev
    # nach Korrektur auffällig: "bestätigt" | "Kandidat" | "nicht bestätigt"
    # nur unkorrigiert (p < 5 %): "Hinweis hält" | "Hinweis verschwindet"
    # sonst: "unauffällig" | "zu wenig Daten"
    verdict: str


class FeaturePatterns(BaseModel):
    feature: str
    description: str
    buckets: list[PatternBucket]


class PatternReport(BaseModel):
    session: str
    symbol: str
    periods: dict[str, str]  # z. B. {"dev": "2010–2019", ...}
    baseline: dict[str, float]  # Ø R aller Trades je Zeitraum
    n_trades: dict[str, int]
    n_tests: int
    fdr_q: float
    n_hints: int  # unkorrigiert auffällig auf dev
    n_hints_hold: int  # … davon auf val in dieselbe Richtung
    features: list[FeaturePatterns]
    highlights: list[dict]  # auffällige Gruppen, stärkste zuerst


def _stat(group: pd.Series, rest: pd.Series) -> PeriodStat:
    n, m = len(group), len(rest)
    t = None
    if n >= 2 and m >= 2:
        se = math.sqrt(group.var(ddof=1) / n + rest.var(ddof=1) / m)
        if se > 0:
            t = round(float((group.mean() - rest.mean()) / se), 2)
    return PeriodStat(
        n=n,
        avg_r=round(float(group.mean()), 3) if n else 0.0,
        win_rate=round(float((group > 0).mean()), 3) if n else 0.0,
        rest_n=m,
        rest_avg_r=round(float(rest.mean()), 3) if m else 0.0,
        t_diff=t,
    )


def _p_value(t: float) -> float:
    """Zweiseitiger p-Wert, Normalverteilung als Näherung (bei n ≥ 30 gut genug)."""
    return math.erfc(abs(t) / math.sqrt(2))


def _fmt(x: float) -> str:
    return f"{x:.2f}".replace(".", ",").replace("-", "−")


def _buckets(feature: str, dev_values: pd.Series) -> list[tuple[str, float | None, float | None, object]]:
    """(Label, lo, hi, Auswahl-Funktion) je Gruppe."""
    if feature in CATEGORICAL:
        names = CATEGORICAL[feature]
        offset = 0 if feature == "feat_weekday" else 1  # Wochentag 0–4, Monat 1–12
        return [(name, i + offset, i + offset, lambda s, v=i + offset: s == v) for i, name in enumerate(names)]
    _, edges = pd.qcut(dev_values, 5, retbins=True, duplicates="drop")
    inner = list(edges[1:-1])
    out = []
    bounds = [None, *inner, None]
    for lo, hi in zip(bounds[:-1], bounds[1:]):
        if lo is None:
            label = f"≤ {_fmt(hi)}"
        elif hi is None:
            label = f"> {_fmt(lo)}"
        else:
            label = f"{_fmt(lo)} … {_fmt(hi)}"
        out.append((label, lo, hi, lambda s, lo=lo, hi=hi: (s > lo if lo is not None else True) & (s <= hi if hi is not None else True)))
    return out


def explore_patterns(table: pd.DataFrame, session: str, symbol: str) -> PatternReport:
    """`table` = `feature_table(...)`; ausgewertet wird `out_r` der gehandelten Tage."""
    traded = table[table["out_status"] == "traded"].copy()
    traded["out_r"] = traded["out_r"].astype(float)
    dev = traded[traded["period"] == "dev"]
    val = traded[traded["period"] == "val"]

    features: list[FeaturePatterns] = []
    tested: list[PatternBucket] = []
    for feature, description in FEATURES.items():
        buckets = []
        for label, lo, hi, select in _buckets(feature, dev[feature]):
            in_dev = select(dev[feature])
            in_val = select(val[feature])
            d = _stat(dev.loc[in_dev, "out_r"], dev.loc[~in_dev, "out_r"])
            v = _stat(val.loc[in_val, "out_r"], val.loc[~in_val, "out_r"]) if len(val) else None
            b = PatternBucket(
                label=label, lo=lo, hi=hi, dev=d, val=v,
                p_dev=round(_p_value(d.t_diff), 4) if d.t_diff is not None and d.n >= MIN_N else None,
                significant=False, verdict="zu wenig Daten" if d.n < MIN_N else "unauffällig",
            )
            buckets.append(b)
            if b.p_dev is not None:
                tested.append(b)
        features.append(FeaturePatterns(feature=feature, description=description, buckets=buckets))

    # Benjamini-Hochberg: größtes k mit p_(k) <= k/m · q → alle bis dahin gelten als auffällig
    ranked = sorted(tested, key=lambda b: b.p_dev)
    m = len(ranked)
    cutoff = 0
    for k, b in enumerate(ranked, start=1):
        if b.p_dev <= k / m * FDR_Q:
            cutoff = k
    for b in ranked[:cutoff]:
        b.significant = True
        v = b.val
        if v is None or v.n < MIN_N_VAL or v.t_diff is None:
            b.verdict = "Kandidat"  # auf val nicht prüfbar
        elif math.copysign(1, v.t_diff) != math.copysign(1, b.dev.t_diff):
            b.verdict = "nicht bestätigt"
        elif abs(v.t_diff) >= CONFIRM_T:
            b.verdict = "bestätigt"
        else:
            b.verdict = "Kandidat"

    # Zweite Stufe: unkorrigiert auffällig – hält der Hinweis auf val oder verschwindet er (typisch für Zufall)?
    for b in ranked[cutoff:]:
        if b.p_dev >= HINT_P:
            break
        v = b.val
        holds = (
            v is not None and v.n >= MIN_N_VAL and v.t_diff is not None
            and math.copysign(1, v.t_diff) == math.copysign(1, b.dev.t_diff) and abs(v.t_diff) >= HOLDS_T
        )
        b.verdict = "Hinweis hält" if holds else "Hinweis verschwindet"

    highlights = [
        {"feature": f.feature, "description": f.description, **b.model_dump()}
        for f in features
        for b in f.buckets
        if b.significant or b.verdict.startswith("Hinweis")
    ]
    highlights.sort(key=lambda h: h["p_dev"])
    hints = [h for h in highlights if h["verdict"].startswith("Hinweis")]

    years = {name: f"{start}–{min(end, 2025)}" for start, end, name in PERIODS}
    return PatternReport(
        session=session,
        symbol=symbol,
        periods=years,
        baseline={"dev": round(float(dev["out_r"].mean()), 3), "val": round(float(val["out_r"].mean()), 3) if len(val) else 0.0},
        n_trades={"dev": len(dev), "val": len(val)},
        n_tests=m,
        fdr_q=FDR_Q,
        n_hints=len(hints),
        n_hints_hold=sum(1 for h in hints if h["verdict"] == "Hinweis hält"),
        features=features,
        highlights=highlights,
    )


if __name__ == "__main__":
    from domain.features import feature_table
    from domain.strategy import SessionRule
    from services.market_data import load_candles

    morning = SessionRule.model_validate({
        "name": "Morgen", "symbol": "GBPUSD",
        "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
        "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
        "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
    })
    table = feature_table(load_candles("GBPUSD", list(range(2009, 2023))), morning)
    report = explore_patterns(table, morning.name, morning.symbol)
    print(f"Trades {report.n_trades} · Basis {report.baseline} · {report.n_tests} Tests · "
          f"Hinweise {report.n_hints}, davon halten {report.n_hints_hold}")
    for h in report.highlights:
        d, v = h["dev"], h["val"]
        print(f"{h['verdict']:>16} | {h['feature']:<26} {h['label']:<18} dev {d['avg_r']:+.3f} vs {d['rest_avg_r']:+.3f} "
              f"(t {d['t_diff']}) | val {v['avg_r']:+.3f} vs {v['rest_avg_r']:+.3f} (t {v['t_diff']}, n {v['n']})")
