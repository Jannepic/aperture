"""Zonen-Erkennung für den Live-Chart: Order Blocks, Fair Value Gaps, Key Levels.

Reines Python (domain/) – kein HTTP, kein LLM, keine DB.
Arbeitet auf einem pandas DataFrame mit OHLC-Daten (Index = DatetimeIndex in UTC).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import time

import pandas as pd


@dataclass
class OrderBlock:
    time: str          # ISO-Zeitstempel der OB-Kerze
    high: float
    low: float
    direction: str     # "bullish" oder "bearish"
    strength: float    # wie stark der folgende Move war (in Vielfachen der OB-Kerze)
    mitigated: bool    # wurde die Zone schon angelaufen?


@dataclass
class FairValueGap:
    time: str          # ISO-Zeitstempel der Mittelkerze
    high: float        # Oberkante der Lücke
    low: float         # Unterkante der Lücke
    direction: str     # "bullish" (Lücke nach oben) oder "bearish" (Lücke nach unten)
    filled: bool       # wurde die Lücke schon geschlossen?


@dataclass
class KeyLevel:
    label: str         # z. B. "Vortag Hoch", "Woche Tief"
    price: float
    kind: str          # "daily_high", "daily_low", "weekly_high", "weekly_low"


def detect_order_blocks(
    df: pd.DataFrame,
    min_impulse_ratio: float = 2.0,
    max_blocks: int = 10,
) -> list[OrderBlock]:
    """Erkennt Order Blocks: die letzte Gegenkerze vor einem starken impulsiven Move.

    Bullish OB: letzte bearische Kerze, bevor der Preis stark steigt.
    Bearish OB: letzte bullische Kerze, bevor der Preis stark fällt.

    `min_impulse_ratio`: Der Move nach der OB-Kerze muss mindestens so viele Male
    größer sein als die OB-Kerze selbst.
    """
    if len(df) < 5:
        return []

    highs = df["high"].values
    lows = df["low"].values
    opens = df["open"].values
    closes = df["close"].values
    times = df.index

    blocks: list[OrderBlock] = []

    for i in range(1, len(df) - 2):
        ob_body = abs(closes[i] - opens[i])
        if ob_body < 1e-6:
            continue

        is_bearish_candle = closes[i] < opens[i]
        is_bullish_candle = closes[i] > opens[i]

        impulse_range = 0.0
        for j in range(i + 1, min(i + 4, len(df))):
            impulse_range = max(impulse_range, abs(closes[j] - closes[i]))

        if impulse_range < ob_body * min_impulse_ratio:
            continue

        if is_bearish_candle and closes[i + 1] > opens[i + 1]:
            # Bullish OB: bearische Kerze gefolgt von starkem bullischem Move
            mitigated = any(lows[j] <= lows[i] for j in range(i + 2, len(df)))
            blocks.append(OrderBlock(
                time=times[i].isoformat(),
                high=float(highs[i]),
                low=float(lows[i]),
                direction="bullish",
                strength=round(impulse_range / ob_body, 1),
                mitigated=mitigated,
            ))
        elif is_bullish_candle and closes[i + 1] < opens[i + 1]:
            # Bearish OB: bullische Kerze gefolgt von starkem bearischem Move
            mitigated = any(highs[j] >= highs[i] for j in range(i + 2, len(df)))
            blocks.append(OrderBlock(
                time=times[i].isoformat(),
                high=float(highs[i]),
                low=float(lows[i]),
                direction="bearish",
                strength=round(impulse_range / ob_body, 1),
                mitigated=mitigated,
            ))

    # Neueste und stärkste zuerst, dann auf max_blocks begrenzen
    blocks.sort(key=lambda b: (-b.strength, b.time))
    # Nur un-mitigierte bevorzugen, aber mitigierte trotzdem zeigen wenn zu wenige
    fresh = [b for b in blocks if not b.mitigated]
    stale = [b for b in blocks if b.mitigated]
    result = (fresh + stale)[:max_blocks]
    result.sort(key=lambda b: b.time)
    return result


def detect_fvgs(
    df: pd.DataFrame,
    min_gap_pips: float = 0,
    pip_size: float = 0.0001,
    max_gaps: int = 10,
) -> list[FairValueGap]:
    """Erkennt Fair Value Gaps (FVGs): 3-Kerzen-Muster wo Kerze 1 und 3 sich nicht überlappen.

    Bullish FVG: Kerze 3 Low > Kerze 1 High → Lücke dazwischen.
    Bearish FVG: Kerze 3 High < Kerze 1 Low → Lücke dazwischen.
    """
    if len(df) < 3:
        return []

    highs = df["high"].values
    lows = df["low"].values
    times = df.index

    gaps: list[FairValueGap] = []

    for i in range(2, len(df)):
        # Bullish FVG: Kerze i (3.) Low ist über Kerze i-2 (1.) High
        if lows[i] > highs[i - 2]:
            gap_size = lows[i] - highs[i - 2]
            if gap_size < min_gap_pips * pip_size:
                continue
            filled = any(lows[j] <= highs[i - 2] for j in range(i + 1, len(df)))
            gaps.append(FairValueGap(
                time=times[i - 1].isoformat(),
                high=float(lows[i]),
                low=float(highs[i - 2]),
                direction="bullish",
                filled=filled,
            ))

        # Bearish FVG: Kerze i (3.) High ist unter Kerze i-2 (1.) Low
        if highs[i] < lows[i - 2]:
            gap_size = lows[i - 2] - highs[i]
            if gap_size < min_gap_pips * pip_size:
                continue
            filled = any(highs[j] >= lows[i - 2] for j in range(i + 1, len(df)))
            gaps.append(FairValueGap(
                time=times[i - 1].isoformat(),
                high=float(lows[i - 2]),
                low=float(highs[i]),
                direction="bearish",
                filled=filled,
            ))

    fresh = [g for g in gaps if not g.filled]
    stale = [g for g in gaps if g.filled]
    result = (fresh + stale)[:max_gaps]
    result.sort(key=lambda g: g.time)
    return result


def detect_key_levels(
    df: pd.DataFrame,
    timezone: str = "Europe/Berlin",
) -> list[KeyLevel]:
    """Berechnet Key Levels: vorheriger Tages- und Wochen-Hoch/Tief."""
    if df.empty:
        return []

    local = df.index.tz_convert(timezone)
    dates = local.date
    unique_days = sorted(set(d for d in dates if d.weekday() < 5))

    if len(unique_days) < 2:
        return []

    levels: list[KeyLevel] = []

    # Vortag Hoch/Tief
    prev_day = unique_days[-2]
    mask = dates == prev_day
    if mask.any():
        day_data = df[mask]
        levels.append(KeyLevel(
            label=f"Vortag Hoch ({prev_day.strftime('%d.%m')})",
            price=float(day_data["high"].max()),
            kind="daily_high",
        ))
        levels.append(KeyLevel(
            label=f"Vortag Tief ({prev_day.strftime('%d.%m')})",
            price=float(day_data["low"].min()),
            kind="daily_low",
        ))

    # Vorwoche Hoch/Tief (falls genug Daten)
    weeks = pd.Series(local).dt.isocalendar()
    week_nums = sorted(set(zip(weeks["year"], weeks["week"])))
    if len(week_nums) >= 2:
        prev_year, prev_week = week_nums[-2]
        prev_week_mask = (weeks["year"] == prev_year).values & (weeks["week"] == prev_week).values
        if prev_week_mask.any():
            week_data = df[prev_week_mask]
            levels.append(KeyLevel(
                label=f"Vorwoche Hoch (KW{prev_week})",
                price=float(week_data["high"].max()),
                kind="weekly_high",
            ))
            levels.append(KeyLevel(
                label=f"Vorwoche Tief (KW{prev_week})",
                price=float(week_data["low"].min()),
                kind="weekly_low",
            ))

    return levels


def detect_all_zones(
    df: pd.DataFrame,
    pip_size: float = 0.0001,
    timezone: str = "Europe/Berlin",
) -> dict:
    """Erkennt alle Zonen und gibt sie als JSON-fähiges Dict zurück."""
    return {
        "order_blocks": [
            {"time": ob.time, "high": ob.high, "low": ob.low,
             "direction": ob.direction, "strength": ob.strength, "mitigated": ob.mitigated}
            for ob in detect_order_blocks(df)
        ],
        "fvgs": [
            {"time": fvg.time, "high": fvg.high, "low": fvg.low,
             "direction": fvg.direction, "filled": fvg.filled}
            for fvg in detect_fvgs(df, pip_size=pip_size)
        ],
        "key_levels": [
            {"label": kl.label, "price": kl.price, "kind": kl.kind}
            for kl in detect_key_levels(df, timezone=timezone)
        ],
    }
