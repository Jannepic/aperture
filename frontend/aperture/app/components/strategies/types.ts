// Spiegel des Pydantic-Schemas aus backend/domain/strategy.py.
// Geprüft wird im Backend – diese Typen helfen nur beim Bauen des Formulars.

export type Symbol = "GBPUSD" | "USDJPY";
export type StopType = "range_middle" | "range_opposite";

export type RiskLimits = {
  risk_per_trade_pct: number;
  daily_stop_pct: number;
  max_drawdown_pause_pct: number;
  max_trades_per_session: number;
};

export type BreakoutModule = {
  type: "breakout";
  buffer_pips: number;
  stop: StopType;
  max_stop_pips: number;
  target_r: number;
  breakeven_at_r: number | null;
};

export type SessionRule = {
  name: string;
  symbol: Symbol;
  timezone: string;
  range_start: string;
  range_end: string;
  min_range_pips: number;
  max_range_pips: number;
  entry_start: string;
  entry_end: string;
  flat_at: string;
  module: BreakoutModule;
};

export type StrategySpec = {
  name: string;
  risk: RiskLimits;
  sessions: SessionRule[];
  unsupported: string[];
};

export type StoredStrategy = {
  id: string;
  name: string;
  source_text: string | null;
  spec: StrategySpec;
  created_at: string;
};

export function emptySession(): SessionRule {
  return {
    name: "Neue Sitzung",
    symbol: "GBPUSD",
    timezone: "Europe/Berlin",
    range_start: "01:00",
    range_end: "08:59",
    min_range_pips: 15,
    max_range_pips: 60,
    entry_start: "09:00",
    entry_end: "10:30",
    flat_at: "11:30",
    module: {
      type: "breakout",
      buffer_pips: 2,
      stop: "range_middle",
      max_stop_pips: 35,
      target_r: 1.5,
      breakeven_at_r: null,
    },
  };
}

export function emptySpec(): StrategySpec {
  return {
    name: "",
    risk: {
      risk_per_trade_pct: 0.5,
      daily_stop_pct: 1.5,
      max_drawdown_pause_pct: 6,
      max_trades_per_session: 1,
    },
    sessions: [emptySession()],
    unsupported: [],
  };
}

// Das Backend liefert Uhrzeiten als "09:00:00" – das Formular arbeitet mit "09:00"
export function normalizeSpec(spec: StrategySpec): StrategySpec {
  const hhmm = (t: string) => t.slice(0, 5);
  return {
    ...spec,
    unsupported: spec.unsupported ?? [],
    sessions: spec.sessions.map((s) => ({
      ...s,
      range_start: hhmm(s.range_start),
      range_end: hhmm(s.range_end),
      entry_start: hhmm(s.entry_start),
      entry_end: hhmm(s.entry_end),
      flat_at: hhmm(s.flat_at),
    })),
  };
}
