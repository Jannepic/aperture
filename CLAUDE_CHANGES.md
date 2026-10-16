# Von Claude geschriebener oder geänderter Code

Damit ich (Janne) nachvollziehen kann, was ich selbst gebaut habe und was ich mir noch genau
anschauen und verstehen muss. Neueste Einträge oben. Jeder Eintrag: Datei – was – warum.

## 16.10.2026

### 23:08 – Karten „Grundlage“ und „Auswertung“ (UI 🎨, „mach du“)
- `frontend/aperture/app/components/backtests/BasisCard.tsx` (neu) – zeigt Daten, Regeln (aus der StrategySpec
  in Klartext) und Annahmen des Tests (Einstieg zum Kerzenschluss, pessimistisch, Kosten, Risiko, kein LLM)
- `frontend/aperture/app/components/backtests/InsightsCard.tsx` (neu) – Ø R nach Wochentag, Monat, Richtung,
  Ausstiegsgrund, Jahr als Balken; bester/schwächster Wochentag/Monat (ab 30 Trades); Overfitting-Warnung
- `frontend/aperture/app/components/backtests/BacktestWorkbench.tsx` – beide Karten eingebunden, `spec` an `RunResult` übergeben

### 23:00 – Backtest-Tab (UI 🎨, „mach du“)
- `frontend/aperture/app/backtests/page.tsx` (neu) – Seite `/backtests`, Login-Prüfung, AppShell
- `frontend/aperture/app/components/backtests/BacktestWorkbench.tsx` (neu) – Einstellungen (Strategie, Jahre,
  Startkapital, Kosten, Challenge oder ohne), `POST /backtests`, Liste früherer Läufe (`GET /backtests`,
  `GET /backtests/{id}`), Ergebnis: Kennzahlen Strategie (R), Konto ($), Challenge, Trade-Tabelle
- `frontend/aperture/app/components/backtests/EquityChart.tsx` (neu) – Linien-Chart als eigenes SVG (keine Bibliothek nötig)
- `frontend/aperture/app/components/backtests/types.ts` (neu) – TypeScript-Typen der Backtest-Antworten
- `frontend/aperture/app/components/NavTabs.tsx` – neuer Tab „Backtest“

### 22:55 – README
- `README.md` – komplett neu (Englisch): Ziel, Problem, Ablauf, Features, Ergebnisse, Stack, Struktur,
  Setup, Ethik, Grenzen, Ausblick, Hinweis auf KI-Unterstützung. Entwurf – von Janne prüfen/anpassen.

### 22:50 – Vermerk-Datei
- `CLAUDE_CHANGES.md` (diese Datei) – Liste aller Änderungen von Claude.

### Block 3 – Backtest-API (ohne ausdrückliches „mach du“ – zum Durchgehen markiert)
- `backend/services/backtests.py` (neu)
  - `Year` – nur Jahre 2000–2025 (dafür gibt es Kursdaten)
  - `BacktestSettings` – Einstellungen eines Laufs: Strategie-ID, Jahre, Startkapital, Kosten in Pips,
    Challenge-Preset oder `None` (ohne Prop-Firm). Bewusst nicht Teil der StrategySpec.
  - `run_full_backtest(spec, settings)` – Daten laden → `run_backtest` → `apply_risk` → optional
    `simulate_challenges`; gibt `summary` (Kennzahlen) und `result` (Trades, Equity-Kurven, Challenge-Versuche) zurück.
- `backend/main.py`
  - Import `HTTPException`, `BacktestSettings`, `run_full_backtest`
  - `POST /backtests` – Strategie aus Supabase laden (RLS → nur eigene, sonst 404), rechnen, in `backtest_runs` speichern
  - `GET /backtests?strategy_id=` – Liste der Läufe (nur summary)
  - `GET /backtests/{run_id}` – ein Lauf mit allen Details
- `backend/services/market_data.py` – `load_candles` nutzt `_load_candles_cached` mit `@lru_cache`
  (Kursdaten bleiben im Speicher: erster Lauf ~12 s, danach ~3 s)
- `backend/domain/risk.py` – `apply_risk(..., stop_when_paused=False)`: bricht ab, sobald die Drawdown-Pause greift
- `backend/domain/challenge.py` – `check_phase` ruft `apply_risk(..., stop_when_paused=True)` auf (schneller)
- SQL (von Janne in Supabase ausgeführt): Tabelle `backtest_runs` mit RLS

### Block 2 – Risk-Engine + Challenge („mach du“)
- `backend/domain/risk.py` – `pip_value_usd`, `ExecutedTrade`, `BlockedTrade`, `DailyBalance`, `RiskReport`, `apply_risk`
  (Positionsgröße vom aktuellen Kontostand, Tagesstopp, Drawdown-Pause, max. Trades pro Sitzung)
- `backend/domain/challenge.py` – `ChallengePhase`, Presets `FTMO_2_STEP`/`FTMO_1_STEP`/`PRESETS`, `PhaseResult`,
  `ChallengeAttempt`, `ChallengeReport`, `check_phase`, `simulate_challenges` (jeden Monat ein Start)

### Block 1 – Backtest („mach du“)
- `backend/domain/backtest.py` – `manage_trade` + `Exit` (Stop vor Ziel, Gaps zum Open, Breakeven ab nächster Kerze,
  Zeitausstieg), `run_backtest(candles_by_symbol, spec, cost_pips=1.0)`, Testblock über 10 Jahre

## 15.10.2026
- `backend/domain/backtest.py` – `Trade`, `SkippedDay`, `BacktestResult.from_trades`, `Entry`, `find_entry` („mach du“)
- `backend/domain/ranges.py` – `PIP_SIZE`, `daily_ranges` („mach du“)
- `backend/services/market_data.py` – `csv_path`, `load_year_m1` (EST → UTC, Duplikate entfernt), `load_candles` (M1 → M5) („mach du“; Janne hatte Datei + Imports angelegt)
- `backend/domain/strategy.py` – fertiggestellt: `field_validator drop_timezone`, `model_validator` für Zeiten/Spanne,
  `StrategySpec(BaseModel)`, Standardwerte, Testblock („mach du“; Grundgerüst der Klassen von Janne)
- `backend/services/llm.py` – Tool-Definition mehrzeilig, Testtext, Rückgabetyp (Funktion selbst von Janne)
- `backend/services/prompts.py` – System-Prompt für den Strategie-Parser (One-Shot, Regeln, Glossar) („mach du“)
- `backend/main.py` – `ParseRequest` + `POST /strategies/parse` („änder es ab“)
- `.gitignore` – PDF-Regel korrigiert, `._*` ergänzt

## UI (Stufe 🎨 – laut CLAUDE.md Claudes Teil)
- `frontend/aperture/app/login/page.tsx`, `app/components/auth/GoogleLoginButton.tsx` (Design), `app/globals.css` (Animationen)
- `frontend/aperture/app/page.tsx` (Dashboard), `app/components/brand.tsx`, `LoginTransition.tsx`, `AppShell.tsx`, `NavTabs.tsx`
- `frontend/aperture/app/components/HealthButton.tsx`, `WhoAmI.tsx`, `auth/LogoutButton.tsx`, `lib/api.ts` (`apiFetch`)
- `frontend/aperture/app/strategies/page.tsx`, `app/components/strategies/` (`StrategyWorkbench.tsx`, `StrategyForm.tsx`, `types.ts`)
- `frontend/aperture/app/auth/callback/route.ts` – nur die Weiterleitung auf `/?login=success` (Rest von Janne)
- `frontend/aperture/app/layout.tsx` – Titel „Aperture“, `lang="de"`

## Doku
- `CLAUDE.md` – angelegt und laufend gepflegt (Regeln, Architektur, Stand)
