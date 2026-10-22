"""Merkmale pro Handelstag + was danach passierte – Grundlage für die Mustererkennung.

Regel Nr. 1 (kein Lookahead): Merkmale (`feat_*`) verwenden NUR Daten, die um `entry_start` schon feststanden –
die Asien-Spanne des Tages und abgeschlossene Vortage. Ergebnisse (`out_*`) sind das, was wir verstehen bzw.
vorhersagen wollen; sie dürfen nie als Merkmal benutzt werden.
"""

from typing import get_args

import pandas as pd

from domain.ranges import PIP_SIZE
from domain.strategy import FeatureFilter, FilterFeature, RiskLimits, SessionRule, StrategySpec

MIN_MINUTES = 500  # ein Vortag zählt erst ab so vielen Minuten Kursdaten (= 100 M5-Kerzen; Feiertage/Wochenend-Reste fallen raus)

# Name → Erklärung (für Dashboard und LLM)
FEATURES: dict[str, str] = {
    "feat_weekday": "Wochentag (0 = Mo … 4 = Fr)",
    "feat_month": "Monat (1–12)",
    "feat_range_pips": "Breite der Referenz-Spanne in Pips",
    "feat_range_rel": "Breite der Spanne im Verhältnis zur Ø Tagesspanne der letzten 14 Tage (0,5 = halb so breit)",
    "feat_asia_drift": "Richtung innerhalb der Spanne: (Schluss − Eröffnung) / Breite, −1 = stark fallend, +1 = stark steigend",
    "feat_close_pos": "Wo der Kurs zum Einstiegsbeginn in der Spanne steht: 0 = am Tief, 1 = am Hoch",
    "feat_above_prev_high_pips": "Spannen-Hoch minus Vortageshoch in Pips (> 0: Vortageshoch schon überschritten)",
    "feat_below_prev_low_pips": "Vortagestief minus Spannen-Tief in Pips (> 0: Vortagestief schon unterschritten)",
    "feat_prev_range_rel": "Spanne des Vortags im Verhältnis zur Ø Tagesspanne (> 1 = unruhiger Vortag)",
    "feat_prev_trend": "Vortag: (Schluss − Eröffnung) / Ø Tagesspanne – Richtung und Stärke des Vortags",
    "feat_prev_close_pos": "Wo der Vortag geschlossen hat: 0 = am Tief, 1 = am Hoch",
    "feat_trend_5d": "Bewegung der letzten 5 Handelstage / Ø Tagesspanne",
    "feat_vol_regime": "Ø Tagesspanne 5 Tage / 50 Tage (> 1 = Markt gerade unruhiger als sonst)",
    "feat_adr14_pips": "Ø Tagesspanne der letzten 14 Handelstage in Pips",
}

assert set(FEATURES) == set(get_args(FilterFeature)), "FEATURES und FilterFeature (strategy.py) müssen gleich sein"

OUTCOMES: dict[str, str] = {
    "out_status": "traded oder Grund, warum nicht (range_too_narrow, range_too_wide, no_breakout, stop_too_wide)",
    "out_r": "Ergebnis des Trades in R nach Kosten (leer, wenn nicht gehandelt)",
    "out_direction": "Richtung des Trades",
    "out_exit": "Ausstiegsgrund des Trades",
    "out_move_pips": "Kursbewegung von Einstiegsbeginn bis flat in Pips (unabhängig vom Trade)",
    "out_up_pips": "größter Anstieg nach Einstiegsbeginn bis flat in Pips",
    "out_down_pips": "größter Rückgang nach Einstiegsbeginn bis flat in Pips",
}

PERIODS = [(2010, 2019, "dev"), (2020, 2022, "val"), (2023, 2100, "holdout")]


def period_of(year: int) -> str:
    """Datensplit: Muster nur auf „dev“ suchen, auf „val“ prüfen, „holdout“ erst ganz am Ende einmal anfassen."""
    return next((name for start, end, name in PERIODS if start <= year <= end), "pre")


def _range_window(local: pd.DataFrame, session: SessionRule) -> pd.DataFrame:
    """Eröffnung, Hoch, Tief, Schluss der Referenz-Spanne pro Tag (Ortszeit der Sitzung)."""
    w = local.between_time(session.range_start, session.range_end)
    asia = w.groupby(w.index.date).agg(
        r_open=("open", "first"), r_high=("high", "max"), r_low=("low", "min"), r_close=("close", "last"),
    )
    asia.index = pd.to_datetime(asia.index)
    return asia


def _previous_days(local: pd.DataFrame) -> pd.DataFrame:
    """Kennzahlen jedes vollständigen Handelstags – später dem jeweils FOLGENDEN Tag als „Vortag“ zugeordnet.

    Funktioniert mit jeder Kerzengröße (M5 aus HistData, Stundenkerzen von Yahoo …): gezählt werden Minuten.
    """
    daily = local.groupby(local.index.date).agg(
        open=("open", "first"), high=("high", "max"), low=("low", "min"), close=("close", "last"), n=("close", "size"),
    )
    daily.index = pd.to_datetime(daily.index)
    candle_minutes = local.index.to_series().diff().dropna().median() / pd.Timedelta(minutes=1) if len(local) > 1 else 5
    full = daily[(daily.index.weekday < 5) & (daily["n"] * candle_minutes >= MIN_MINUTES)].copy()
    day_range = full["high"] - full["low"]
    full["adr14"] = day_range.rolling(14).mean()  # Ø Tagesspanne inkl. dieses (abgeschlossenen) Tages
    full["adr5"] = day_range.rolling(5).mean()
    full["adr50"] = day_range.rolling(50).mean()
    full["close_5_before"] = full["close"].shift(5)
    return full


def day_features(
    candles_utc: pd.DataFrame, session: SessionRule, history_utc: pd.DataFrame | None = None,
) -> pd.DataFrame:
    """Eine Zeile pro Werktag mit allen `feat_*`-Spalten. Index: Datum (Ortszeit der Sitzung).

    `candles_utc`: Kerzen für die Referenz-Spanne (M5). `history_utc`: optional andere Kerzen für die Vortage
    (z. B. Yahoo-Stundenkerzen über Monate, wenn es M5 nur für wenige Tage gibt). Standard: dieselben Kerzen.
    """
    pip = PIP_SIZE[session.symbol]
    local = candles_utc.tz_convert(session.timezone)
    asia = _range_window(local, session)
    asia = asia[asia.index.weekday < 5]
    prev = _previous_days((history_utc if history_utc is not None else candles_utc).tz_convert(session.timezone))

    # Jedem Tag den letzten vollständigen Handelstag DAVOR zuordnen (allow_exact_matches=False → nie der Tag selbst)
    df = pd.merge_asof(
        asia.reset_index(names="date"), prev.reset_index(names="prev_date"),
        left_on="date", right_on="prev_date", direction="backward", allow_exact_matches=False,
    ).set_index("date")

    width = df["r_high"] - df["r_low"]
    prev_width = df["high"] - df["low"]
    f = pd.DataFrame(index=df.index)
    f["feat_weekday"] = df.index.weekday
    f["feat_month"] = df.index.month
    f["feat_range_pips"] = width / pip
    f["feat_range_rel"] = width / df["adr14"]
    f["feat_asia_drift"] = (df["r_close"] - df["r_open"]) / width
    f["feat_close_pos"] = (df["r_close"] - df["r_low"]) / width
    f["feat_above_prev_high_pips"] = (df["r_high"] - df["high"]) / pip
    f["feat_below_prev_low_pips"] = (df["low"] - df["r_low"]) / pip
    f["feat_prev_range_rel"] = prev_width / df["adr14"]
    f["feat_prev_trend"] = (df["close"] - df["open"]) / df["adr14"]
    f["feat_prev_close_pos"] = (df["close"] - df["low"]) / prev_width
    f["feat_trend_5d"] = (df["close"] - df["close_5_before"]) / df["adr14"]
    f["feat_vol_regime"] = df["adr5"] / df["adr50"]
    f["feat_adr14_pips"] = df["adr14"] / pip

    f = f.replace([float("inf"), float("-inf")], float("nan")).dropna().round(3)
    f.index = f.index.date
    f.index.name = "date"
    return f


def day_outcomes(candles_utc: pd.DataFrame, session: SessionRule, cost_pips: float = 1.0) -> pd.DataFrame:
    """Was nach `entry_start` passierte: Ergebnis des Ausbruch-Trades (aus dem Backtest) + reine Kursbewegung."""
    from domain.backtest import run_backtest  # hier statt oben: backtest.py importiert features.py (Filter)

    pip = PIP_SIZE[session.symbol]
    session = session.model_copy(update={"filters": []})  # Ergebnisse immer OHNE Filter – sonst fehlen Tage
    spec = StrategySpec(
        name="features",
        risk=RiskLimits(risk_per_trade_pct=0.5, daily_stop_pct=1.5, max_drawdown_pause_pct=6, max_trades_per_session=1),
        sessions=[session],
    )
    bt = run_backtest({session.symbol: candles_utc}, spec, cost_pips=cost_pips)
    rows: dict = {s.date: {"out_status": s.reason} for s in bt.skipped}
    for t in bt.trades:
        rows[t.date] = {"out_status": "traded", "out_r": t.r_multiple, "out_direction": t.direction, "out_exit": t.exit_reason}
    out = pd.DataFrame.from_dict(rows, orient="index")
    for col in ["out_r", "out_direction", "out_exit"]:
        if col not in out:
            out[col] = None

    local = candles_utc.tz_convert(session.timezone)
    asia = _range_window(local, session)
    asia.index = asia.index.date
    after = local[(local.index.time >= session.entry_start) & (local.index.time < session.flat_at)]
    move = after.groupby(after.index.date).agg(a_high=("high", "max"), a_low=("low", "min"), a_close=("close", "last"))
    move = move.join(asia["r_close"], how="inner")
    out = out.join(pd.DataFrame({
        "out_move_pips": (move["a_close"] - move["r_close"]) / pip,
        "out_up_pips": (move["a_high"] - move["r_close"]) / pip,
        "out_down_pips": (move["r_close"] - move["a_low"]) / pip,
    }).round(1), how="left")
    out.index.name = "date"
    return out


def _fmt(x: float) -> str:
    return f"{x:g}".replace(".", ",").replace("-", "−")


def filter_reason(filters: list[FeatureFilter], row: pd.Series | None) -> str | None:
    """Grund, warum die Filter einen Tag blockieren – oder None, wenn gehandelt werden darf."""
    if not filters:
        return None
    if row is None:
        return "Filter: Merkmale fehlen (zu wenig Vorlauf-Daten)"
    for f in filters:
        value = float(row[f.feature])
        if f.blocks(value):
            if f.min is None:
                bounds = f"≤ {_fmt(f.max)}"
            elif f.max is None:
                bounds = f"≥ {_fmt(f.min)}"
            else:
                bounds = _fmt(f.min) if f.min == f.max else f"{_fmt(f.min)} … {_fmt(f.max)}"
            rule = "nicht handeln bei" if f.mode == "skip" else "nur handeln bei"
            return f"Filter {f.feature} = {_fmt(round(value, 3))} ({rule} {bounds})"
    return None


def feature_table(candles_utc: pd.DataFrame, session: SessionRule, cost_pips: float = 1.0) -> pd.DataFrame:
    """Merkmale + Ergebnisse + Datensplit („dev“/„val“/„holdout“) – eine Zeile pro Handelstag."""
    table = day_features(candles_utc, session).join(day_outcomes(candles_utc, session, cost_pips), how="inner")
    table.insert(0, "period", [period_of(d.year) for d in table.index])
    return table


if __name__ == "__main__":
    import random

    from domain.insights import group_stat
    from services.market_data import load_candles

    morning = SessionRule.model_validate({
        "name": "Morgen", "symbol": "GBPUSD",
        "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
        "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
        "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
    })
    candles = load_candles("GBPUSD", list(range(2009, 2026)))  # 2009 nur als Vorlauf für die 50-Tage-Werte
    table = feature_table(candles, morning)
    table = table[table["period"] != "pre"]
    print(f"{len(table)} Handelstage · {table['period'].value_counts().to_dict()}")
    print(table.head(3).T)

    # Lookahead-Probe: Merkmale eines Tages dürfen sich nicht ändern, wenn alle Daten ab entry_start fehlen
    random.seed(1)
    for day in random.sample(list(table.index), 5):
        cut = pd.Timestamp.combine(day, morning.entry_start).tz_localize(morning.timezone).tz_convert("UTC")
        early = day_features(candles[candles.index < cut], morning).loc[day]
        assert early.equals(table.loc[day, list(FEATURES)].astype(early.dtype)), f"Lookahead am {day}!"
    print("\nLookahead-Probe: 5 zufällige Tage – Merkmale identisch ohne Daten ab 09:00 ✓")

    # Vorgeschmack Mustererkennung: Ø R der Trades je Fünftel eines Merkmals – NUR auf den Entwicklungsdaten
    dev = table[(table["period"] == "dev") & (table["out_status"] == "traded")]
    for feat in ["feat_range_rel", "feat_prev_trend", "feat_close_pos", "feat_vol_regime"]:
        print(f"\n{feat} – {FEATURES[feat]}")
        for bucket, g in dev.groupby(pd.qcut(dev[feat], 5), observed=True):
            s = group_stat(str(bucket), g["out_r"].astype(float).tolist())
            print(f"  {s.label:>20}  n={s.n:4}  Ø {s.avg_r:+.3f} R  t={s.t_stat}")
