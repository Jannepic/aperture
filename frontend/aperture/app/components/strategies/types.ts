// Spiegel des Pydantic-Schemas aus backend/domain/strategy.py.
// Geprüft wird im Backend – diese Typen helfen nur beim Bauen des Formulars.

export type Symbol = "GBPUSD" | "USDJPY" | "XAUUSD" | "XAGUSD" | "NSXUSD" | "SPXUSD" | "GRXEUR";

// Spiegel von backend/domain/instruments.py (Namen fürs Dashboard)
export const MARKETS: { symbol: Symbol; label: string }[] = [
  { symbol: "GBPUSD", label: "GBP/USD" },
  { symbol: "USDJPY", label: "USD/JPY" },
  { symbol: "XAUUSD", label: "Gold" },
  { symbol: "XAGUSD", label: "Silber" },
  { symbol: "NSXUSD", label: "Nasdaq 100" },
  { symbol: "SPXUSD", label: "S&P 500" },
  { symbol: "GRXEUR", label: "DAX" },
];
export const marketLabel = (symbol: string) => MARKETS.find((m) => m.symbol === symbol)?.label ?? symbol;

// GET /instruments
export type InstrumentInfo = {
  symbol: Symbol;
  label: string;
  kind: "fx" | "metal" | "index";
  pip: number;
  unit: string;
  digits: number;
  cost_pips: number;
  cost_bp: number | null;
  available: boolean;
  years: [number, number] | null;
};
export type StopType = "range_middle" | "range_opposite";

export type RiskLimits = {
  risk_per_trade_pct: number;
  daily_stop_pct: number;
  max_drawdown_pause_pct: number;
  max_trades_per_session: number;
};

export type BreakoutModule = {
  type?: "breakout"; // ältere Strategien haben kein "type" → Ausbruch
  buffer_pips: number;
  stop: StopType;
  max_stop_pips: number;
  target_r: number;
  breakeven_at_r: number | null;
};

// A2 Sweep-Umkehr: über Hoch/unter Tief hinaus, dann Schluss zurück in der Spanne → Gegenrichtung
export type SweepModule = {
  type: "sweep";
  sweep_pips: number;
  stop_buffer_pips: number;
  max_stop_pips: number;
  target_r: number;
  breakeven_at_r: number | null;
};

export type StrategyModule = BreakoutModule | SweepModule;

export const isSweep = (m: StrategyModule): m is SweepModule => m.type === "sweep";

export function defaultModule(type: "breakout" | "sweep", from?: StrategyModule): StrategyModule {
  const keep = { max_stop_pips: from?.max_stop_pips ?? 35, target_r: from?.target_r ?? 1.5, breakeven_at_r: from?.breakeven_at_r ?? null };
  return type === "sweep"
    ? { type: "sweep", sweep_pips: 3, stop_buffer_pips: 2, ...keep }
    : { type: "breakout", buffer_pips: 2, stop: "range_middle", ...keep };
}

// Merkmale aus backend/domain/features.py (FilterFeature in strategy.py)
export type FilterFeature =
  | "feat_weekday" | "feat_month" | "feat_range_pips" | "feat_range_rel" | "feat_asia_drift" | "feat_close_pos"
  | "feat_above_prev_high_pips" | "feat_below_prev_low_pips" | "feat_prev_range_rel" | "feat_prev_trend"
  | "feat_prev_close_pos" | "feat_trend_5d" | "feat_vol_regime" | "feat_adr14_pips";

export type FeatureFilter = {
  feature: FilterFeature;
  mode: "skip" | "only"; // skip = an Tagen im Bereich nicht handeln, only = nur an Tagen im Bereich
  min: number | null;
  max: number | null;
  note?: string | null;
};

// Kurzname + Erklärung je Merkmal (Formular, Muster-Explorer, Basis-Karte)
export const FEATURE_INFO: Record<FilterFeature, { short: string; hint: string }> = {
  feat_weekday: { short: "Wochentag", hint: "0 = Mo, 1 = Di, 2 = Mi, 3 = Do, 4 = Fr" },
  feat_month: { short: "Monat", hint: "1 = Jan … 12 = Dez" },
  feat_range_pips: { short: "Spannen-Breite (Pips)", hint: "Breite der Referenz-Spanne in Pips" },
  feat_range_rel: { short: "Spanne relativ zur Tagesspanne", hint: "0,5 = halb so breit wie die Ø Tagesspanne der letzten 14 Tage" },
  feat_asia_drift: { short: "Richtung in der Spanne", hint: "−1 = stark fallend, +1 = stark steigend" },
  feat_close_pos: { short: "Kurs in der Spanne bei Einstiegsbeginn", hint: "0 = am Tief, 1 = am Hoch" },
  feat_above_prev_high_pips: { short: "Spannen-Hoch vs. Vortageshoch", hint: "Pips; > 0 = Vortageshoch schon überschritten" },
  feat_below_prev_low_pips: { short: "Spannen-Tief vs. Vortagestief", hint: "Pips; > 0 = Vortagestief schon unterschritten" },
  feat_prev_range_rel: { short: "Vortag: Unruhe", hint: "Spanne des Vortags / Ø Tagesspanne; > 1 = unruhiger als sonst" },
  feat_prev_trend: { short: "Vortag: Trend", hint: "(Schluss − Eröffnung) / Ø Tagesspanne; −0,5 = deutlich gefallen" },
  feat_prev_close_pos: { short: "Vortag: Schlusslage", hint: "0 = am Tief geschlossen, 1 = am Hoch" },
  feat_trend_5d: { short: "Trend der letzten 5 Tage", hint: "Bewegung 5 Tage / Ø Tagesspanne" },
  feat_vol_regime: { short: "Volatilität jetzt vs. sonst", hint: "Ø Tagesspanne 5 Tage / 50 Tage; > 1 = unruhiger als sonst" },
  feat_adr14_pips: { short: "Ø Tagesspanne (Pips)", hint: "Durchschnitt der letzten 14 Handelstage" },
};

const fmtNum = (v: number) => String(v).replace(".", ",").replace("-", "−");

// „Vortag: Trend ≤ −0,49 → nicht handeln“
export function describeFilter(f: FeatureFilter): string {
  const bounds =
    f.min == null ? `≤ ${fmtNum(f.max ?? 0)}` : f.max == null ? `≥ ${fmtNum(f.min)}` : f.min === f.max ? `= ${fmtNum(f.min)}` : `${fmtNum(f.min)} … ${fmtNum(f.max)}`;
  return `${FEATURE_INFO[f.feature]?.short ?? f.feature} ${bounds} → ${f.mode === "skip" ? "nicht handeln" : "nur dann handeln"}`;
}

// Backend-Texte wie „Filter feat_prev_trend = −1,29 …“ lesbar machen → „Filter Vortag: Trend = −1,29 …“
export function humanizeFeatures(text: string): string {
  return text.replace(/feat_[a-z0-9_]+/g, (k) => FEATURE_INFO[k as FilterFeature]?.short ?? k);
}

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
  module: StrategyModule;
  filters?: FeatureFilter[];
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
    filters: [],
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
      filters: s.filters ?? [],
    })),
  };
}
