from datetime import time
from typing import Annotated, Literal

from pydantic import BaseModel, Discriminator, Field, Tag, field_validator, model_validator

from domain.instruments import Symbol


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


class SweepModule(BaseModel):
    """A2 Sweep-Umkehr: Der Kurs sticht im Einstiegsfenster mindestens `sweep_pips` über das Spannen-Hoch (unter das
    Tief) und SCHLIESST danach wieder innerhalb der Spanne → Einstieg in die Gegenrichtung zum Schlusskurs.
    Stop hinter dem Extrem seit Einstiegsbeginn + `stop_buffer_pips`."""

    type: Literal["sweep"] = "sweep"
    sweep_pips: float = Field(gt=0)
    stop_buffer_pips: float = Field(ge=0)
    max_stop_pips: float = Field(gt=0)
    target_r: float = Field(gt=0)
    breakeven_at_r: float | None = Field(default=None, gt=0)


class BounceModule(BaseModel):
    """Mean Reversion: Kurs nähert sich der Spanngrenze im Einstiegsfenster, ohne auszubrechen →
    Trade zur Gegenseite. `zone_pips`: wie nah am Rand der Close sein muss."""

    type: Literal["bounce"] = "bounce"
    zone_pips: float = Field(gt=0)
    stop_buffer_pips: float = Field(ge=0)
    max_stop_pips: float = Field(gt=0)
    target_r: float = Field(gt=0)
    breakeven_at_r: float | None = Field(default=None, gt=0)


class PullbackModule(BaseModel):
    """Trendfortsetzung: Kurs bricht aus (Close jenseits Rand + `breakout_pips`), zieht sich dann
    zur Spanngrenze zurück (Close innerhalb `pullback_pips` des Rands) → Einstieg in Ausbruchrichtung."""

    type: Literal["pullback"] = "pullback"
    breakout_pips: float = Field(gt=0)
    pullback_pips: float = Field(gt=0)
    stop: Literal["range_middle", "range_opposite"]
    max_stop_pips: float = Field(gt=0)
    target_r: float = Field(gt=0)
    breakeven_at_r: float | None = Field(default=None, gt=0)


def _module_type(value) -> str:
    """Welcher Baustein? Fehlt "type" (ältere Strategien, LLM), ist es der Ausbruch."""
    if isinstance(value, dict):
        return value.get("type", "breakout")
    return getattr(value, "type", "breakout")


Module = Annotated[
    Annotated[BreakoutModule, Tag("breakout")]
    | Annotated[SweepModule, Tag("sweep")]
    | Annotated[BounceModule, Tag("bounce")]
    | Annotated[PullbackModule, Tag("pullback")],
    Discriminator(_module_type),
]


# Merkmale aus domain/features.py, nach denen gefiltert werden kann (nur Daten, die bei Einstiegsbeginn feststehen)
FilterFeature = Literal[
    "feat_weekday", "feat_month", "feat_range_pips", "feat_range_rel", "feat_asia_drift", "feat_close_pos",
    "feat_above_prev_high_pips", "feat_below_prev_low_pips", "feat_prev_range_rel", "feat_prev_trend",
    "feat_prev_close_pos", "feat_trend_5d", "feat_vol_regime", "feat_adr14_pips",
]


class FeatureFilter(BaseModel):
    """Bedingung für einen Handelstag, z. B. „nicht handeln, wenn der Vortag stark gefallen ist“.

    Bereich [min, max] (beide Grenzen inklusive, None = offen). mode "skip": an Tagen IM Bereich nicht handeln;
    mode "only": nur an Tagen im Bereich handeln.
    """

    feature: FilterFeature
    mode: Literal["skip", "only"] = "skip"
    min: float | None = None
    max: float | None = None
    note: str | None = None  # Begründung, z. B. „Muster-Explorer: hält auf 2020–2022“

    @model_validator(mode="after")
    def check_bounds(self):
        if self.min is None and self.max is None:
            raise ValueError("Ein Filter braucht mindestens eine Grenze (min oder max)")
        if self.min is not None and self.max is not None and self.min > self.max:
            raise ValueError("Filter: min muss kleiner oder gleich max sein")
        return self

    def matches(self, value: float) -> bool:
        """Liegt der Wert im Bereich?"""
        return (self.min is None or value >= self.min) and (self.max is None or value <= self.max)

    def blocks(self, value: float) -> bool:
        """Verhindert dieser Filter den Handel an einem Tag mit diesem Wert?"""
        return self.matches(value) if self.mode == "skip" else not self.matches(value)


class SessionRule(BaseModel):
    name: str
    symbol: Symbol
    timezone: str = "Europe/Berlin"
    range_start: time
    range_end: time
    min_range_pips: float = Field(gt=0)
    max_range_pips: float = Field(gt=0)
    entry_start: time
    entry_end: time
    flat_at: time
    module: Module
    filters: list[FeatureFilter] = Field(default_factory=list)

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
