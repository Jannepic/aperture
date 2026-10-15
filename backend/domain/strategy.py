from datetime import time
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class RiskLimits(BaseModel):
    risk_per_trade_pct: float = Field(gt=0, le=2)
    daily_stop_pct: float = Field(gt=0, le=5)
    max_drawdown_pause_pct: float = Field(gt=0, le=10)
    max_trades_per_session: int = Field(ge=1, le=5)


class BreakoutModule(BaseModel):
    type: Literal["breakout"] = "breakout"
    buffer_pips: float = Field(ge=0)
    stop: Literal["range_middle", "range_opposite"]
    max_stop_pips: float = Field(gt=0)
    target_r: float = Field(gt=0)
    breakeven_at_r: float | None = Field(default=None, gt=0)


class SessionRule(BaseModel):
    name: str
    symbol: Literal["GBPUSD", "USDJPY"]
    timezone: str = "Europe/Berlin"
    range_start: time
    range_end: time
    min_range_pips: float = Field(gt=0)
    max_range_pips: float = Field(gt=0)
    entry_start: time
    entry_end: time
    flat_at: time
    module: BreakoutModule

    @field_validator("range_start", "range_end", "entry_start", "entry_end", "flat_at")
    @classmethod
    def drop_timezone(cls, value: time) -> time:
        return value.replace(tzinfo=None)

    @model_validator(mode="after")
    def check_times_and_range(self):
        if self.min_range_pips >= self.max_range_pips:
            raise ValueError("min_range_pips muss kleiner als max_range_pips sein")
        if not self.range_end < self.entry_start:
            raise ValueError("Die Referenz-Spanne muss vor dem Einstiegsfenster enden")
        if not self.entry_start < self.entry_end <= self.flat_at:
            raise ValueError("Es muss gelten: entry_start < entry_end <= flat_at")
        return self


class StrategySpec(BaseModel):
    name: str
    risk: RiskLimits
    sessions: list[SessionRule] = Field(min_length=1)
    unsupported: list[str] = Field(default_factory=list)


if __name__ == "__main__":
    data = {
        "name": "FTMO GBPUSD/USDJPY (LLM-gestützt)",
        "risk": {
            "risk_per_trade_pct": 0.5,
            "daily_stop_pct": 1.5,
            "max_drawdown_pause_pct": 6,
            "max_trades_per_session": 1,
        },
        "sessions": [
            {
                "name": "Morgen",
                "symbol": "GBPUSD",
                "range_start": "01:00",
                "range_end": "08:59",
                "min_range_pips": 15,
                "max_range_pips": 60,
                "entry_start": "09:00",
                "entry_end": "10:30",
                "flat_at": "11:30",
                "module": {
                    "buffer_pips": 2,
                    "stop": "range_middle",
                    "max_stop_pips": 35,
                    "target_r": 1.5,
                    "breakeven_at_r": 1.0,
                },
            }
        ],
        "unsupported": [
            "A2 Sweep-Umkehr",
            "B1 Fix-Umkehr (Abendsitzung USDJPY)",
            "B2 Zins-Divergenz",
            "LLM-Regime-Filter",
            "News-Sperren",
            "Spread-Filter",
            "Dollar-Klumpenrisiko",
        ],
    }

    spec = StrategySpec.model_validate(data)
    print(spec.model_dump_json(indent=2))

    # Absichtlich falsch: Einstieg endet nach flat_at → muss abgelehnt werden
    broken = {**data["sessions"][0], "entry_end": "12:00"}
    try:
        SessionRule.model_validate(broken)
    except ValueError as e:
        print("\nWie erwartet abgelehnt:\n", e)
