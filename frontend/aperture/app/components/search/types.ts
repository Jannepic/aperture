// Spiegel von backend/services/search.py + domain/search.py (POST/GET /search …)
import type { FeatureFilter, StrategySpec } from "@/app/components/strategies/types";

export type Summary = {
  n: number;
  avg_r: number;
  total_r: number;
  win_rate: number;
  t_stat: number | null;
  max_dd_r: number;
  profit_factor: number | null;
  years: Record<string, number>;
};

export type Verdict = "hält" | "schwach" | "zerfällt" | "zu wenig Prüfdaten";

export type Candidate = {
  id: string;
  symbol: string;
  symbol_label: string;
  kind: "breakout" | "sweep" | "bounce" | "pullback";
  kind_label: string;
  timing: { key: string; label: string; range: string; entry: string; flat: string };
  description: string;
  filters: FeatureFilter[];
  dev: Summary;
  val: Summary | null;
  verdict: Verdict;
  spec: StrategySpec;
};

export type SearchJob = {
  id: string;
  status: "running" | "done" | "error";
  phase: string;
  done: number;
  total: number;
  seconds: number;
  symbols: string[];
  cost_factor: number;
  points: [number, number][]; // [Trades, t-Wert] je getesteter Variante (Stichprobe)
  best: { t: number; label: string; avg_r: number; n: number } | null;
  result: {
    n_tested: number;
    chance_t: number;
    candidates: Candidate[];
    periods: { dev: string; val: string; holdout: string };
  } | null;
  error: string | null;
  holdout: Record<string, Summary>;
};
