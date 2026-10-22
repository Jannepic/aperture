"""Muster-Explorer für eine gespeicherte Strategie: Kursdaten laden → Merkmal-Tabelle → Muster suchen.

Lädt nur 2009–2022 (2009 als Vorlauf für die 50-Tage-Werte, dann dev + val) – die Holdout-Jahre werden für die
Suche gar nicht erst geladen. Ergebnis wird im Prozess zwischengespeichert (Rechnung dauert ~10–15 s).
"""

from domain.features import feature_table
from domain.patterns import PatternReport, explore_patterns
from domain.strategy import StrategySpec
from services.market_data import load_candles

YEARS = list(range(2009, 2023))
_cache: dict[str, PatternReport] = {}


def pattern_report(spec: StrategySpec, session_name: str | None = None) -> PatternReport:
    """`session_name` = None → erste Sitzung der Strategie. LookupError, wenn es die Sitzung nicht gibt."""
    session = next((s for s in spec.sessions if session_name in (None, s.name)), None)
    if session is None:
        raise LookupError(f"Sitzung „{session_name}“ gibt es in dieser Strategie nicht")

    key = session.model_dump_json()  # gleiche Regeln → gleiches Ergebnis, egal welche Strategie
    if key not in _cache:
        table = feature_table(load_candles(session.symbol, YEARS), session)
        _cache[key] = explore_patterns(table, session.name, session.symbol)
    return _cache[key]
