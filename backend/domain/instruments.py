"""Alle Märkte an EINER Stelle: Pip-Größe, Kosten, Live-Ticker, passende Zeitpläne der Strategie-Suche.

Neuer Markt = neue Zeile hier + HistData-Dateien in backend/data/HistData/<SYMBOL>/.
„Pip“ heißt hier einfach „Recheneinheit des Marktes“: bei Devisen der Pip, bei Silber 1 Cent, bei Indizes 1 Punkt.
"""

from dataclasses import dataclass
from typing import Literal

Symbol = Literal["GBPUSD", "GBPJPY", "USDJPY", "XAUUSD", "XAGUSD", "NSXUSD", "SPXUSD", "GRXEUR"]


@dataclass(frozen=True)
class Instrument:
    symbol: str
    label: str
    kind: Literal["fx", "metal", "index"]
    pip: float  # Größe einer Recheneinheit im Kurs
    unit: str  # wie die Einheit im Dashboard heißt
    digits: int  # Nachkommastellen im Chart
    cost_pips: float  # typische Kosten pro Trade (Spread + Kommission) in Einheiten – Devisen, bzw. zur Anzeige heute
    yahoo: str  # Ticker für die Live-Ansicht (Futures bei Metallen/US-Indizes – Preis weicht leicht vom CFD ab)
    pip_value_usd: float | None  # Wert einer Einheit pro Lot in USD; None = aus dem Kurs (USD/JPY)
    timings: tuple[str, ...]  # Zeitpläne (Keys aus domain/search.py), die für diesen Markt Sinn ergeben
    cost_bp: float | None = None  # Kosten in Basispunkten vom Kurs (Indizes/Metalle: Spread wächst mit dem Preis)


FX = ("tokyo", "frankfurt", "asia_london", "london_noon", "ny_open", "evening")
US_INDEX = ("asia_london", "london_noon", "ny_open", "us_orb", "us_power")

INSTRUMENTS: dict[str, Instrument] = {
    "GBPUSD": Instrument("GBPUSD", "GBP/USD", "fx", 0.0001, "Pips", 5, 1.0, "GBPUSD=X", 10.0, FX),
    "GBPJPY": Instrument("GBPJPY", "GBP/JPY", "fx", 0.01, "Pips", 3, 1.5, "GBPJPY=X", None, FX),
    "USDJPY": Instrument("USDJPY", "USD/JPY", "fx", 0.01, "Pips", 3, 1.0, "USDJPY=X", None, FX),
    # Kosten in Basispunkten (1 bp = 0,01 % vom Kurs): Spread + etwas Schlupf eines typischen CFD-Brokers
    "XAUUSD": Instrument("XAUUSD", "Gold", "metal", 0.1, "× 10 Cent", 2, 3.0, "GC=F", 10.0, FX + ("us_orb",), cost_bp=1.0),
    "XAGUSD": Instrument("XAGUSD", "Silber", "metal", 0.01, "Cent", 3, 2.5, "SI=F", 50.0, FX + ("us_orb",), cost_bp=7.0),
    "NSXUSD": Instrument("NSXUSD", "Nasdaq 100", "index", 1.0, "Punkte", 2, 2.0, "NQ=F", 1.0, US_INDEX, cost_bp=1.0),
    "SPXUSD": Instrument("SPXUSD", "S&P 500", "index", 1.0, "Punkte", 2, 0.6, "ES=F", 1.0, US_INDEX, cost_bp=1.0),
    "GRXEUR": Instrument("GRXEUR", "DAX", "index", 1.0, "Punkte", 1, 1.5, "^GDAXI", 1.1,
                         ("frankfurt", "dax_open", "london_noon", "ny_open"), cost_bp=1.0),
}

PIP_SIZE: dict[str, float] = {s: i.pip for s, i in INSTRUMENTS.items()}


def cost_in_pips(symbol: str, price, factor: float = 1.0):
    """Kosten eines Trades in Einheiten – bei Indizes/Metallen abhängig vom Kurs (funktioniert auch mit numpy-Arrays)."""
    inst = instrument(symbol)
    if inst.cost_bp is None:
        return inst.cost_pips * factor
    return price * inst.cost_bp / 10_000 / inst.pip * factor


def instrument(symbol: str) -> Instrument:
    try:
        return INSTRUMENTS[symbol]
    except KeyError:
        raise ValueError(f"Markt {symbol} ist nicht hinterlegt (domain/instruments.py)") from None
