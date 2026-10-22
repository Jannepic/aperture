from pytest import approx
from domain.ranges import daily_ranges
from tests.conf_test import make_candles

def test_range_ignores_candles_outside_the_window(morning_session):
    candles = make_candles([
        ("00:55", 1.2700, 1.3000, 1.2400, 1.2700),   # zu früh
        ("01:00", 1.2500, 1.2510, 1.2490, 1.2500),
        ("05:00", 1.2500, 1.2530, 1.2480, 1.2510),
        ("08:55", 1.2510, 1.2520, 1.2500, 1.2515),
        ("09:00", 1.2560, 1.2600, 1.2550, 1.2590),   # schon Einstiegsfenster
    ])
    day = daily_ranges(candles, morning_session).iloc[0]

    assert day.range_high == approx(...)
    assert day.range_low == approx(...)
    assert day.range_mid == approx(...)
    assert day.width_pips == approx(...)
    assert day.tradeable == ...