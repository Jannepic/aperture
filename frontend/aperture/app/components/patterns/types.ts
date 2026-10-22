// Spiegel von backend/domain/patterns.py (GET /patterns/{strategy_id})

export type PeriodStat = {
  n: number;
  avg_r: number;
  win_rate: number;
  rest_n: number;
  rest_avg_r: number;
  t_diff: number | null;
};

export type Verdict =
  | "bestätigt"
  | "Kandidat"
  | "nicht bestätigt"
  | "Hinweis hält"
  | "Hinweis verschwindet"
  | "unauffällig"
  | "zu wenig Daten";

export type PatternBucket = {
  label: string;
  lo: number | null;
  hi: number | null;
  dev: PeriodStat;
  val: PeriodStat | null;
  p_dev: number | null;
  significant: boolean;
  verdict: Verdict;
};

export type FeaturePatterns = { feature: string; description: string; buckets: PatternBucket[] };

export type PatternReport = {
  session: string;
  symbol: string;
  periods: Record<"dev" | "val" | "holdout", string>;
  baseline: { dev: number; val: number };
  n_trades: { dev: number; val: number };
  n_tests: number;
  fdr_q: number;
  n_hints: number;
  n_hints_hold: number;
  features: FeaturePatterns[];
  highlights: (PatternBucket & { feature: string; description: string })[];
};
