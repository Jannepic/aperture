"""CSV-Export eines Copy-Trading-Anbieters (Myfxbook, MQL5, cTrader, MetaTrader …) → Liste von ProviderTrade.

Spalten werden über typische Namen erkannt; wer ein exotisches Format hat, gibt die Zuordnung selbst mit (`mapping`).
Zahlen wie „1.234,56“, „1,234.56“ oder „$-12.50“ und Zeiten wie „2024.03.12 14:05“ werden verstanden.
"""

import io
import re

import pandas as pd

from domain.signal_check import ProviderTrade

FIELDS = ["close_time", "profit", "open_time", "symbol", "direction", "volume", "sl", "commission", "swap", "type"]

# Erkennung: Spaltenname (klein, ohne Leer-/Sonderzeichen) → Feld. Reihenfolge = Priorität.
SYNONYMS: dict[str, list[str]] = {
    "close_time": ["closedate", "closetime", "closingtime", "closingdate", "timeclose", "dateclose", "close", "time1", "exittime"],
    "open_time": ["opendate", "opentime", "openingtime", "openingdate", "timeopen", "dateopen", "entrytime", "time"],
    "profit": ["netprofit", "netusd", "neteur", "netprofitusd", "profit", "gain", "pl", "pnl", "netpl", "result", "grossusd"],
    "symbol": ["symbol", "item", "instrument", "pair", "market"],
    "direction": ["openingdirection", "direction", "action", "side", "type", "buysell"],
    "volume": ["lots", "lot", "volume", "size", "closingquantity", "quantity", "qty", "units"],
    "sl": ["sl", "stoploss", "stop"],
    "commission": ["commission", "commissions", "comm", "fee", "fees"],
    "swap": ["swap", "swaps", "rollover"],
}

NON_TRADES = {"balance", "deposit", "withdrawal", "credit", "transfer", "bonus"}


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def read_table(csv_text: str) -> pd.DataFrame:
    """Trennzeichen (; , Tab) selbst erkennen."""
    df = pd.read_csv(io.StringIO(csv_text.strip()), sep=None, engine="python", dtype=str)
    df.columns = [c.strip() for c in df.columns]
    return df.dropna(how="all")


def detect_mapping(columns: list[str]) -> dict[str, str | None]:
    """Feld → Spaltenname (oder None). MetaTrader/MQL5 haben zwei „Time“-Spalten: erste = Eröffnung, zweite = Schluss."""
    keys = {c: _key(c) for c in columns}
    used: set[str] = set()
    out: dict[str, str | None] = {}
    for field in ["close_time", "open_time", "profit", "symbol", "direction", "volume", "sl", "commission", "swap"]:
        out[field] = None
        for syn in SYNONYMS[field]:
            hit = next((c for c, k in keys.items() if k == syn and c not in used), None)
            if hit:
                out[field] = hit
                used.add(hit)
                break
    # Spalte „Type“ zusätzlich merken, um Einzahlungen/Balance-Zeilen herauszufiltern
    out["type"] = next((c for c, k in keys.items() if k == "type"), None)
    return out


def _number(value) -> float | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    s = re.sub(r"[^\d,.\-+]", "", str(value).replace("−", "-"))
    if not s or s in {"-", "+"}:
        return None
    if "," in s and "." in s:  # das Zeichen, das zuletzt kommt, ist das Dezimalzeichen
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".") if len(s.split(",")[-1]) != 3 else s.replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def _times(series: pd.Series) -> pd.Series:
    s = series.astype(str).str.strip().str.replace(r"^(\d{4})\.(\d{2})\.(\d{2})", r"\1-\2-\3", regex=True)
    a = pd.to_datetime(s, errors="coerce", format="mixed", dayfirst=False)
    b = pd.to_datetime(s, errors="coerce", format="mixed", dayfirst=True)
    return b if b.notna().sum() > a.notna().sum() else a


def _direction(value) -> str | None:
    v = str(value).lower()
    if any(w in v for w in ("buy", "long", "kauf")):
        return "long"
    if any(w in v for w in ("sell", "short", "verkauf")):
        return "short"
    return None


def parse_trades(csv_text: str, mapping: dict[str, str | None] | None = None) -> tuple[list[ProviderTrade], dict, list[str], int]:
    """→ (Trades, benutzte Zuordnung, alle Spalten, übersprungene Zeilen)."""
    df = read_table(csv_text)
    columns = list(df.columns)
    m = detect_mapping(columns) | {k: v for k, v in (mapping or {}).items() if v}
    if not m.get("close_time") or not m.get("profit"):
        raise ValueError("Spalten für Schlusszeit und Gewinn nicht gefunden – bitte unten selbst zuordnen")

    # Einzahlungen, Balance-Buchungen usw. sind keine Trades – stehen je nach Export in „Type“ oder „Action“
    for col in {m.get("type"), m.get("direction")} - {None}:
        df = df[~df[col].astype(str).str.strip().str.lower().isin(NON_TRADES)]

    close = _times(df[m["close_time"]])
    open_ = _times(df[m["open_time"]]) if m.get("open_time") else pd.Series([pd.NaT] * len(df), index=df.index)
    profit = df[m["profit"]].map(_number)
    for extra in ("commission", "swap"):  # nur dazuzählen, wenn es eigene Spalten sind
        if m.get(extra) and m[extra] != m["profit"]:
            profit = profit + df[m[extra]].map(_number).fillna(0)

    trades, skipped = [], 0
    for i in df.index:
        if pd.isna(close[i]) or profit[i] is None or pd.isna(profit[i]):
            skipped += 1
            continue
        sl = _number(df.at[i, m["sl"]]) if m.get("sl") else None
        trades.append(ProviderTrade(
            close_time=close[i].to_pydatetime(),
            profit=float(profit[i]),
            open_time=None if pd.isna(open_[i]) else open_[i].to_pydatetime(),
            symbol=str(df.at[i, m["symbol"]]).strip() if m.get("symbol") else None,
            direction=_direction(df.at[i, m["direction"]]) if m.get("direction") else None,
            volume=_number(df.at[i, m["volume"]]) if m.get("volume") else None,
            has_sl=(sl is not None and sl != 0) if m.get("sl") else None,
        ))
    return trades, m, columns, skipped
