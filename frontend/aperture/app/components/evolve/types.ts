import type { FeatureFilter } from "@/app/components/strategies/types";
import type { Summary, Verdict } from "@/app/components/search/types";

export type EvolveCandidate = {
  id: string;
  symbol: string;
  symbol_label: string;
  kind: "breakout" | "sweep" | "bounce" | "pullback";
  kind_label: string;
  timing: { key: string; label: string; range?: string; entry?: string; flat?: string };
  description: string;
  filters: FeatureFilter[];
  dev: Summary;
  val: Summary | null;
  verdict: Verdict;
  spec: Record<string, unknown>;
};

export type GenHistory = {
  generation: number;
  best_t: number;
  avg_t: number;
  viable: number;
};

export type EvolveJob = {
  id: string;
  status: "running" | "done" | "error";
  phase: string;
  gen_done: number;
  gen_total: number;
  seconds: number;
  symbols: string[];
  cost_factor: number;
  generations: number;
  pop_size: number;
  best: { t: number; label: string; avg_r: number; n: number } | null;
  result: {
    n_evaluated: number;
    chance_t: number;
    candidates: EvolveCandidate[];
    periods: { dev: string; val: string };
  } | null;
  error: string | null;
  history: GenHistory[];
};
