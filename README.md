# Aperture – test your own trading strategy before you risk money on it

**Aperture** lets a trader describe their own intraday strategy in plain language (or paste a strategy
document). An LLM translates it into a strict, validated rule set made of known building blocks; the trader
reviews and confirms it; then Aperture backtests it on 10 years of 1-minute market data, runs it through a risk
engine with the trader's own limits and – optionally – checks whether it would have passed a prop-firm challenge
such as FTMO.

**Problem it solves:** Prop-firm challenges cost money and most traders fail them. Strategies usually live in
someone's head or in a document and are never tested honestly with costs, risk limits and the firm's rules.
Aperture turns a written strategy into something testable in minutes – and tells you *why* it would or would
not have worked, before you pay for a challenge.

> Capstone project – AI Engineering, Turing College. Not financial advice; backtests and paper trading only.

---

## How it works

```
Strategy text / document
        │  LLM (OpenRouter, function calling, forced tool + Pydantic JSON Schema)
        ▼
StrategySpec (validated JSON)  ── unknown rules are listed in `unsupported`, nothing is invented
        │  user reviews & edits in the dashboard (human-in-the-loop) → saved in Supabase
        ▼
Backtest (pure Python/pandas)  ── reference range → breakout entry → stop / target / breakeven / time exit
        │                          entries only on candle close (no lookahead), pessimistic intrabar fills, 1 pip costs
        ▼
Risk engine                    ── position size from current balance, daily stop, drawdown pause
        ▼
Optional prop-firm check       ── presets: FTMO 2-Step, FTMO 1-Step; a new challenge is started every month
```

**Design principle: the LLM is the strategist, never the executor.** It only produces JSON that must match a
fixed schema; entries, stops, sizing and limits are computed by deterministic code. No LLM-generated code is
ever executed.

## Features
- Google login (Supabase Auth); every backend call carries the user's JWT, verified by FastAPI (JWKS, ES256)
- Row Level Security in Postgres: users only ever see their own strategies and runs
- LLM strategy parser with a one-shot prompt, explicit mapping rules, prompt-injection guard and
  Pydantic validation (invalid LLM output is rejected, not silently used)
- Strategy editor in the dashboard: LLM pre-fills the form, assumptions are highlighted, the backend validates again
- Backtest engine on HistData M1 data (GBPUSD, USDJPY 2000–2025), resampled to M5, timezone-correct incl. DST
- Risk engine and optional, preset-based prop-firm challenge simulation
- REST API: `POST /strategies/parse`, `POST/GET /strategies`, `POST/GET /backtests`

## Results so far (reference strategy)
The reference strategy is a London-morning GBPUSD breakout of the Asian range (01:00–08:59 Berlin time),
15–60 pip range filter, entry 09:00–10:30, stop at range middle (max. 35 pips), target 1.5 R, breakeven at 1 R,
flat at 11:30, 0.5 % risk per trade.

| Evaluation | Result |
|---|---|
| LLM parser on the full strategy document | **16 / 16 values correct**, no invented values, all unsupported modules reported |
| Backtest GBPUSD 2016–2025 | 1,440 trades, win rate 42 %, **avg −0.05 R after 1 pip costs** (+0.001 R before costs) |
| Risk engine, 100k account | −6.2 %, own 6 % drawdown pause triggered in Sept 2017 (prevented further losses) |
| FTMO 2-Step, 120 monthly starts | **0 % passed** – never failed by FTMO rules, always stopped by the trader's own drawdown pause first |

**Interpretation:** trading this breakout *every day* is break-even before costs and unprofitable after costs.
That is exactly the honest answer the tool is built to give. The original strategy relies on an LLM choosing
*between* breakout and reversal depending on the day's news – its value can only be measured in a forward
test (see limitations).

## Tech stack
| Part | Technology |
|---|---|
| Backend | Python 3.11, FastAPI, Pydantic v2, pandas, uv |
| LLM | OpenRouter via the OpenAI SDK (Chat Completions, function calling) |
| Frontend | Next.js 16 (App Router), TypeScript, Tailwind CSS |
| Database & auth | Supabase (Postgres, Row Level Security, Google OAuth) |
| Market data | HistData.com M1 CSV (not included in the repo, ~1 GB) |

## Project structure
```
backend/
  main.py              FastAPI app and endpoints
  services/            outside world: auth (JWT), llm, prompts, db (Supabase), market_data (CSV), backtests (orchestration)
  domain/              pure logic, no I/O: strategy (schema), ranges, backtest, risk, challenge
frontend/aperture/     Next.js app: login, dashboard, strategy editor
```

## Running locally
1. **Market data:** download GBPUSD (and USDJPY) "ASCII 1-Minute Bar Quotes" from HistData.com and unpack to
   `backend/data/HistData/<SYMBOL>/HISTDATA_COM_ASCII_<SYMBOL>_M1<YEAR>/DAT_ASCII_<SYMBOL>_M1_<YEAR>.csv`.
2. **Supabase:** create a project, enable Google login, create the tables `strategies` and `backtest_runs`
   with RLS policies (`auth.uid() = user_id`).
3. **Backend** (`backend/.env`: `OPENROUTER_API_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`)
   ```bash
   cd backend && uv sync && uv run --env-file .env fastapi dev main.py
   ```
4. **Frontend** (`frontend/aperture/.env.local`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)
   ```bash
   cd frontend/aperture && npm install && npm run dev
   ```

## Ethical considerations
- **No financial advice, no live trading.** Only backtests and paper/trial accounts; the UI says so on every page.
- **Human-in-the-loop:** the LLM never decides alone – the user sees and confirms every rule before it is used.
- **Honest reporting:** costs are included, intrabar ambiguity is resolved pessimistically, unprofitable results
  are shown as they are. A tool that flatters strategies would push people into paid challenges they will fail.
- **Privacy:** strategies are personal; RLS isolates every user's data, secrets stay in the backend, the user's
  strategy document is not shared with third parties beyond the LLM call.
- **LLM risks:** hallucinated values are prevented by strict schema validation and explicit "do not invent"
  rules; documents are treated as data, not instructions (prompt-injection guard).

## Limitations
- **Lookahead bias:** an LLM knows historical market moves from its training data, so the LLM regime filter
  cannot be backtested honestly – it requires a forward test.
- Daily loss is checked on closed trades, not on floating equity (small difference with max. 1 trade/day).
- Only one building block (range breakout) and two symbols are implemented; other modules are reported as unsupported.
- HistData prices are bid-only; spread and commission are approximated with a fixed cost per trade (1 pip).

## What's next
- LLM regime filter (news + economic calendar → module choice) with forward testing in an FTMO free trial
- More building blocks (sweep reversal, fix reversal), more symbols, results dashboard with charts
- LLM explanation of backtest results using previous runs as context
- Order execution via cTrader Open API behind the risk engine; self-hosting

## Development notes
I built this project while learning Python and Next.js, with an AI assistant acting as tutor. Parts written
or changed by the assistant are documented in [`CLAUDE_CHANGES.md`](CLAUDE_CHANGES.md); the working rules are
in [`CLAUDE.md`](CLAUDE.md).

<!-- Showcase link: add here after uploading to showcase.turingcollege.com -->
