// Spiegel von backend/domain/signal_check.py + POST /signal-check

export type Level = "red" | "amber" | "green";

export type SignalReport = {
  n: number;
  first: string;
  last: string;
  months: number;
  start_balance: number | null;
  total: number;
  return_pct: number | null;
  win_rate: number;
  avg_win: number;
  avg_loss: number;
  payoff: number | null;
  profit_factor: number | null;
  expectancy: number;
  t_stat: number | null;
  luck_probability: number | null;
  max_dd: number;
  max_dd_pct: number | null;
  longest_losing_streak: number;
  worst_losing_run: number;
  profitable_months: string;
  best5_share: number | null;
  martingale: { lots_after_loss: number; lots_after_win: number; ratio: number | null; jump_share: number; max_lots: number; min_lots: number; flag: boolean } | null;
  grid: { max_same_symbol: number; max_total: number; flag: boolean } | null;
  no_sl_share: number | null;
  monte_carlo: {
    dd_median: number;
    dd_p95: number;
    dd_unit: string;
    final_p5: number;
    final_median: number;
    final_p95: number;
    loss_probability: number;
    histogram: number[];
    histogram_edges: number[];
  };
  equity: { date: string; value: number }[];
  monthly: { month: string; profit: number; pct: number | null }[];
  findings: { level: Level; title: string; text: string }[];
  verdict: Level;
  verdict_text: string;
};

export type SignalResponse = {
  report: SignalReport;
  mapping: Record<string, string | null>;
  columns: string[];
  skipped: number;
};

export const MAPPING_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: "close_time", label: "Schlusszeit", required: true },
  { key: "profit", label: "Gewinn/Verlust", required: true },
  { key: "open_time", label: "Eröffnungszeit" },
  { key: "symbol", label: "Markt" },
  { key: "direction", label: "Richtung (Buy/Sell)" },
  { key: "volume", label: "Lots/Volumen" },
  { key: "sl", label: "Stop-Loss" },
  { key: "commission", label: "Kommission" },
  { key: "swap", label: "Swap" },
];
