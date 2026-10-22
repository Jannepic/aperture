import pandas as pd
import pytest
from domain.strategy import SessionRule

@pytest.fixture
def morning_session() -> SessionRule:
    """Die Morgensitzung aus der PDF – steht jedem Test zur Verfügung, der sie als Parameter nennt."""
    return SessionRule.model_validate({
        "name": "Morgen", "symbol": "GBPUSD",
        "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
        "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
        "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
    })


def make_candles(rows: list[tuple[str, float, float, float, float]], day: str = "2025-01-15") -> pd.DataFrame:
    """Kerzen aus (Uhrzeit Berlin, open, high, low, close) bauen – im selben Format wie load_candles (UTC)."""
    index = pd.DatetimeIndex([pd.Timestamp(f"{day} {t}") for t, *_ in rows]).tz_localize("Europe/Berlin")
    df = pd.DataFrame([r[1:] for r in rows], columns=["open", "high", "low", "close"], index=index)
    return df.tz_convert("UTC")