import pytest
from pydantic import ValidationError

from domain.strategy import StrategySpec

def valid_data():
    return {
        "name": "FTMO GBPUSD Morgen",
        "risk": {"risk_per_trade_pct": 0.5, "daily_stop_pct": 1.5, "max_drawdown_pause_pct": 6, "max_trades_per_session": 1},
        "sessions": [{
            "name": "Morgen", "symbol": "GBPUSD",
            "range_start": "01:00", "range_end": "08:59", "min_range_pips": 15, "max_range_pips": 60,
            "entry_start": "09:00", "entry_end": "10:30", "flat_at": "11:30",
            "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
        }],
    }

def test_daily_stop_above_ftmo_limit_is_rejected():
    data = valid_data()
    data["risk"]["daily_stop_pct"] = 8
    with pytest.raises(ValidationError):
        StrategySpec.model_validate(data)


def test_valid_strategy():
    spec = StrategySpec.model_validate(valid_data())
    assert spec.sessions[0].module.target_r == 1.5


def test_entry_after_flat_is_rejected():
    data = valid_data()
    data["sessions"][0]["entry_end"] = "12:00"
    with pytest.raises(ValidationError):
        StrategySpec.model_validate(data)
        