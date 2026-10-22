from functools import lru_cache
from pathlib import Path

import pandas as pd

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "HistData"

SOURCE_TZ = "Etc/GMT+5"
TARGET_TZ = "UTC"


def csv_path(symbol: str, year: int) -> Path:
    return DATA_DIR / symbol / f"HISTDATA_COM_ASCII_{symbol}_M1{year}" / f"DAT_ASCII_{symbol}_M1_{year}.csv"


def load_year_m1(symbol: str, year: int) -> pd.DataFrame:
    """Eine Jahres-Datei mit 1-Minuten-Kerzen laden, Zeiten in Berlin-Zeit."""
    df = pd.read_csv(
        csv_path(symbol, year),
        sep=";",
        header=None,
        names=["time", "open", "high", "low", "close", "volume"],
    )
    df["time"] = pd.to_datetime(df["time"], format="%Y%m%d %H%M%S")
    df["time"] = df["time"].dt.tz_localize(SOURCE_TZ).dt.tz_convert(TARGET_TZ)
    df = df.set_index("time").drop(columns="volume").sort_index()
    return df[~df.index.duplicated(keep="last")]


def available_years(symbol: str) -> list[int]:
    """Für welche Jahre liegen HistData-Dateien dieses Marktes im Ordner?"""
    folder = DATA_DIR / symbol
    if not folder.is_dir():
        return []
    return sorted(int(p.name[-4:]) for p in folder.glob(f"HISTDATA_COM_ASCII_{symbol}_M1*") if csv_path(symbol, int(p.name[-4:])).exists())


def load_candles(symbol: str, years: list[int], timeframe: str = "5min") -> pd.DataFrame:
    """M1-Daten mehrerer Jahre laden und zu größeren Kerzen (Standard: M5) zusammenfassen.
    Jahre ohne Datei werden übersprungen (z. B. Indizes erst ab Nov. 2010)."""
    have = set(available_years(symbol))
    use = tuple(sorted(y for y in years if y in have))
    if not use:
        raise FileNotFoundError(f"Keine Kursdaten für {symbol} in {sorted(years)} (Ordner backend/data/HistData/{symbol})")
    return _load_candles_cached(symbol, use, timeframe)


# Das Laden von 10 Jahren dauert einige Sekunden. Der Cache merkt sich das Ergebnis pro
# (Symbol, Jahre, Zeitrahmen) im Arbeitsspeicher – ab dem zweiten Backtest geht es sofort.
@lru_cache(maxsize=8)
def _load_candles_cached(symbol: str, years: tuple[int, ...], timeframe: str) -> pd.DataFrame:
    m1 = pd.concat([load_year_m1(symbol, year) for year in years]).sort_index()
    candles = m1.resample(timeframe).agg(
        {"open": "first", "high": "max", "low": "min", "close": "last"}
    )
    return candles.dropna()


if __name__ == "__main__":
    df = load_candles("GBPUSD", [2025])
    print(df.head())
    print(df.tail(3))
    print(len(df), "M5-Kerzen")
