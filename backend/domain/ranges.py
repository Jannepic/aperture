import pandas as pd
from domain.strategy import SessionRule



from domain.instruments import PIP_SIZE  # noqa: E402,F401 – zentral in instruments.py, hier weiter importierbar


def daily_ranges(candles: pd.DataFrame, session: SessionRule) -> pd.DataFrame:
    local = candles.tz_convert(session.timezone)
    in_range = local.between_time(session.range_start, session.range_end)
    ranges = in_range.groupby(in_range.index.date).agg(
        range_high=("high", "max"),
        range_low=("low", "min"),
    )
    ranges.index.name = "date"
    ranges["range_mid"] = (ranges["range_high"] + ranges["range_low"]) / 2
    ranges["width_pips"] = ((ranges["range_high"] - ranges["range_low"]) / PIP_SIZE[session.symbol]).round(1)
    ranges["tradeable"] = ranges["width_pips"].between(session.min_range_pips, session.max_range_pips)

    return ranges


if __name__ == "__main__":
    from services.market_data import load_candles

    morning = SessionRule.model_validate({
        "name": "Morgen",
        "symbol": "GBPUSD",
        "range_start": "01:00",
        "range_end": "08:59",
        "min_range_pips": 15,
        "max_range_pips": 60,
        "entry_start": "09:00",
        "entry_end": "10:30",
        "flat_at": "11:30",
        "module": {"buffer_pips": 2, "stop": "range_middle", "max_stop_pips": 35, "target_r": 1.5, "breakeven_at_r": 1.0},
    })

    ranges = daily_ranges(load_candles("GBPUSD", [2025]), morning)
    print(ranges.head(10))
    print(f"\n{len(ranges)} Handelstage, davon handelbar: {ranges['tradeable'].mean():.0%}")
    print(f"Breite: Median {ranges['width_pips'].median()} Pips, "
          f"zu schmal {(ranges['width_pips'] < 15).mean():.0%}, zu breit {(ranges['width_pips'] > 60).mean():.0%}")
