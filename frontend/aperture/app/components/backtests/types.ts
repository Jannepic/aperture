// Spiegel der Antworten von POST/GET /backtests (backend/services/backtests.py)

export type ChallengePreset = "ftmo_2step" | "ftmo_1step";

export type BacktestSummary = {
  period: { from: number; to: number };
  backtest: {
    n_trades: number;
    win_rate: number;
    avg_r: number;
    total_r: number;
    profit_factor: number | null;
    max_drawdown_r: number;
    skip_reasons: Record<string, number>;
  };
  risk: {
    start_balance: number;
    end_balance: number;
    return_pct: number;
    max_drawdown_pct: number;
    block_reasons: Record<string, number>;
    paused_on: string | null;
    executed: number;
  };
  challenge: {
    preset: ChallengePreset;
    n_passed: number;
    n_failed: number;
    n_paused: number;
    n_open: number;
    pass_rate: number;
    median_days_to_pass: number | null;
    outcome_reasons: Record<string, number>;
    phases: string[];
  } | null;
};

export type BacktestTrade = {
  date: string;
  session: string;
  direction: "long" | "short";
  entry_time: string;
  exit_time: string;
  entry_price: number;
  exit_price: number;
  stop_pips: number;
  exit_reason: "stop" | "target" | "breakeven" | "time";
  r: number;
  pnl_usd: number | null;
};

// Spiegel von backend/domain/insights.py
export type GroupStat = {
  label: string;
  n: number;
  win_rate: number;
  avg_r: number;
  total_r: number;
  t_stat: number | null;
  reliable: boolean;
};

export type BacktestInsights = {
  overall: GroupStat;
  max_drawdown_r: number;
  longest_losing_streak: number;
  profitable_years: string;
  by_year: GroupStat[];
  by_weekday: GroupStat[];
  by_direction: GroupStat[];
  by_exit_reason: GroupStat[];
  by_session: GroupStat[];
  by_stop_pips: GroupStat[];
  notable: { dimension: string; label: string; n: number; avg_r: number; t_stat: number }[];
  groups_tested: number;
};

export type BacktestDetails = {
  trades: BacktestTrade[];
  insights?: BacktestInsights | null;
  equity_r: { date: string; r: number }[];
  equity_usd: { date: string; balance: number }[];
  challenge_attempts: {
    start_date: string;
    status: "passed" | "failed" | "paused" | "open";
    days: number | null;
    reason: string | null;
    profit_pct: number;
    phases_passed: number;
  }[];
};

export type BacktestRun = {
  id: string;
  strategy_id: string;
  settings: {
    years: number[];
    start_balance: number;
    cost_pips: number | null; // null = Standardkosten je Markt
    challenge: ChallengePreset | null;
  };
  summary: BacktestSummary;
  result?: BacktestDetails;
  created_at: string;
};
