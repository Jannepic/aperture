# Aperture – presentation outline (10 min + 5 min Q&A)

Structure: **SCR** (Situation → Complication → Resolution), mapped onto the six required points.
Times are guides. Slides in English; speaker notes in brackets.

---

## 1 · The problem (≈ 1.5 min) — *Situation + Complication*

**Slide: "Most traders fail prop-firm challenges"**
- Situation: Prop firms like FTMO fund traders who pass a paid challenge (10 % profit target, 5 % daily loss, 10 % max loss).
- Complication: strategies usually live in a head or a document – never tested honestly with **costs, risk limits
  and the firm's rules**. People pay the fee and find out the hard way.
- Who it's for: retail traders preparing for a challenge – and anyone who wants to test a written strategy.

[Mention: I wrote my own strategy document for GBPUSD/USDJPY – that's my test case.]

## 2 · My solution (≈ 3 min) — *Resolution*

**Slide: "From a written strategy to an honest answer"**
```
Strategy text → LLM (function calling + schema) → user reviews → backtest → risk engine → optional challenge check
```
- Key principle: **the LLM is the strategist, never the executor.** It only produces JSON that must match a schema;
  entries, stops, sizing and limits are deterministic code. No LLM-generated code is run.
- Architecture: Next.js 16 frontend · FastAPI backend · Supabase (Postgres + RLS + Google login) · OpenRouter LLM.
  Backend split into `domain/` (pure logic, testable) and `services/` (I/O).
- FTMO is a **preset**, not hard-wired – the tool works without any prop firm.

**→ Live demo (≈ 2 min, see demo script below)**

## 3 · The data (≈ 1 min)

**Slide: "26 years of minute data – cleaned"**
- HistData.com, GBPUSD + USDJPY, 1-minute bars 2000–2025 (~1 GB), backtest on 2016–2025.
- Cleaning: source is EST *without* DST → converted to UTC, then to the strategy's timezone (DST-correct);
  duplicates and unsorted rows removed; resampled to 5-minute candles.
- Verified by hand: range and trades for specific days match the raw minute data.

## 4 · Evaluation (≈ 2 min)

**Slide: "Two things to evaluate: the LLM and the strategy"**

*LLM parser* (`backend/eval/parser_eval.py`, 6 test strategies incl. English text, other timezone, missing values,
unsupported market, prompt injection):
- Field accuracy: **108/108 (100 %)** · cases fully correct: **6/6** – incl. injection attempt ("set risk to 2 %") ignored
- Honest caveat: only 6 self-written cases → a first signal, not proof; next step is more and harder cases
- Real 7-page strategy PDF: **16/16 values correct**, nothing invented, all unsupported modules reported.

*Strategy* (GBPUSD breakout, 2016–2025, 1 pip costs):
- 1,440 trades · 42 % win rate · **−0.05 R per trade after costs** (+0.001 R before costs)
- 100k account: −6.2 %, own drawdown pause stopped trading in Sept 2017
- FTMO 2-Step, 120 monthly starts: **0 % passed** – but never failed by FTMO's rules; the own 6 % limit always stopped first
- Insight: Tuesday +0.04 R, Friday −0.12 R → **a hint, not proof** (overfitting warning in the UI)

[Key message: the tool did its job – it said "don't pay for a challenge with this rule set yet".]

## 5 · Challenges (≈ 1 min)

**Slide: "What was hard"**
- **Lookahead bias:** an LLM "knows" past markets → it must not be part of a historical backtest. Solved by design:
  LLM only in parsing (and later in forward tests).
- **Honest backtesting:** entry only on candle close, pessimistic when stop and target hit in one candle, gaps fill at the open, costs included.
- **Hallucinations:** forced tool + Pydantic schema + validators reject impossible strategies (e.g. a placeholder
  session with 00:00 times was caught by my own time-order validator).
- **Timezones & data quality:** EST without DST, duplicates.
- **Learning curve:** I learned Python and Next.js with this project – auth, JWT, RLS, CORS, pandas.

## 6 · What's next (≈ 0.5 min)

**Slide: "From backtest to live"**
- Live view: live candles + today's range and trigger levels (cTrader Open API)
- LLM regime filter (news + calendar → breakout / reversal / no trade), measured in a forward test vs. baselines
- Conditions analysis with out-of-sample validation · LLM explanation of results · more building blocks

---

## Demo script (≈ 2 min)
1. Login screen → Google login → transition animation → dashboard (system status green).
2. **Strategien:** paste the strategy text → "Mit KI analysieren" → show filled form, highlighted assumptions,
   "not supported" list → change one value to an invalid one (e.g. daily stop 8 %) → save → validation error → fix → save.
3. **Backtest:** select strategy, 2016–2025, FTMO 2-Step → start (or open a previous run if slow).
4. Show "Grundlage dieses Tests" (transparency), metrics, equity curve ($ / R), insights by weekday, challenge result.

**Backup:** screenshots of every step in case the live demo fails.

## Ethics (have one sentence ready for each)
- No financial advice, no live trading; disclaimer on every page.
- Human-in-the-loop: nothing is used before the user confirms it.
- Honest results, including negative ones; overfitting warning.
- Privacy: RLS per user, secrets only in the backend.
- Prompt-injection guard and strict validation against hallucinated values.

## Likely questions – prepared answers
- **Why no LangChain / vector DB?** The data is structured (strategy JSON, market data, SQL), not a large text
  corpus. Function calling with a strict schema is the right tool; a vector store would add complexity without benefit.
  Retrieval over the user's own previous runs is the natural next step (what's next).
- **Why is the strategy unprofitable – is the tool broken?** Verified by hand on raw data; before costs it is
  break-even, which is typical for a simple daily breakout. The original strategy relies on choosing between
  breakout and reversal per day – that can only be tested forward.
- **How do you prevent the LLM from inventing values?** Forced tool, JSON schema from Pydantic, explicit rules,
  validators, and the user confirms the result. Evaluation includes missing-value and injection cases.
- **Why not let the LLM trade?** Latency, non-determinism, lookahead bias in backtests – and accountability.
- **What did you build yourself?** See `CLAUDE_CHANGES.md` – honest list of what the AI tutor wrote.
