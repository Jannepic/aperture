# Von Claude geschriebener oder geänderter Code

Damit ich (Janne) nachvollziehen kann, was ich selbst gebaut habe und was ich mir noch genau
anschauen und verstehen muss. Neueste Einträge oben. Jeder Eintrag: Datei – was – warum.

## 16.10.2026

### 23:50 – Abgabe-fertig
- `supabase/schema.sql` (neu) – beide Tabellen + RLS zum Nachbauen
- `frontend/aperture/README.md` – Standard-Text von create-next-app durch kurzen Verweis ersetzt
- `README.md` – Setup verweist auf schema.sql und .env.example, Parser-Evaluation, yfinance, Projektstruktur ergänzt
- `CLAUDE.md` – Stand 16.10. aktualisiert

### 23:46 – Standard-Zeiteinstellungen fürs Daytrading (UI 🎨)
- `frontend/aperture/app/components/live/LivePanel.tsx` – Start: Sitzung + 5m; Zeitraum-Wechsel setzt passende Kerzengröße
  (Sitzung/1 Tag → 5m, 3 Tage → 15m, Alle → 1h); Kerzengröße bleibt manuell änderbar

### 23:42 – Live-Chart überarbeitet (UI 🎨)
- `frontend/aperture/app/components/live/LiveChart.tsx` – X-Achse mit Uhrzeit + Datum (Abstand passt sich an),
  Preis-Achse links, Zeitraum `session|1d|3d|all`, Kerzengröße 5m/15m/1h (Zusammenfassung im Browser),
  Fadenkreuz mit Tooltip (Zeit, OHLC, %), Beschriftung der Linien als Labels. Fehler behoben: bei „Sitzung“ fehlten alle Zeitangaben
- `frontend/aperture/app/components/live/LivePanel.tsx` – Umschalter Zeitraum (Sitzung · 1 Tag · 3 Tage · Alle) und Kerzengröße

### 23:37 – Live-Ansicht: ganzer Verlauf + Marktwechsel („mach du“)
- `backend/services/live.py` – `SYMBOLS = list(PIP_SIZE)` (neuer Markt = neuer Eintrag in PIP_SIZE), `candles_json`,
  `live_view(spec, symbol)` liefert ALLE Kerzen eines Marktes (~5 Tage) + nur die Sessions, die diesen Markt handeln
- `backend/main.py` – `GET /live/{strategy_id}?symbol=USDJPY`, 400 bei unbekanntem Markt
- `frontend/aperture/app/components/live/LiveChart.tsx` – neu geschrieben: X-Achse nach Kerzen-Index (keine Lücken
  über Nacht/Wochenende), Modus „Alle Tage“ / „Sitzung“, Tagesbeschriftung, Linie „Jetzt“
- `frontend/aperture/app/components/live/LivePanel.tsx` – Umschalter GBPUSD/USDJPY (Liste kommt vom Backend),
  Umschalter Alle Tage/Sitzung, Hinweis wenn die Strategie den Markt nicht handelt

### 23:27 – Live-Ansicht („mach du“ für den Endpoint, UI 🎨)
- `backend/services/live.py` (neu) – `fetch_intraday` (yfinance `GBPUSD=X`, 5-Min-Kerzen, 60 s Cache, UTC),
  `session_view` (wendet `daily_ranges`/`find_entry`/`manage_trade` auf die HEUTIGEN abgeschlossenen Kerzen an →
  Status + Linien + Trade), `live_view(spec)`
- `backend/main.py` – Import `live_view`, neuer Endpoint `GET /live/{strategy_id}` (geschützt, Strategie per RLS)
- `frontend/aperture/app/components/live/LiveChart.tsx` (neu) – Kerzen-Chart als SVG mit Spanne, Einstiegsfenster,
  flat-Linie, Triggern, Stop/Ziel, Ein-/Ausstieg
- `frontend/aperture/app/components/live/LivePanel.tsx` (neu) – Strategie wählen, `GET /live/{id}`, jede Minute aktualisieren, Status-Badge
- `frontend/aperture/app/page.tsx` – `<LivePanel />` auf dem Dashboard
- `README.md` – Live-Ansicht unter Features, API-Liste, „What's next“ angepasst

### 23:21 – Dashboard-Zahlen korrigiert (UI 🎨)
- `frontend/aperture/app/page.tsx` – Karte „Backtests“ zählt jetzt echte Läufe aus `backtest_runs` (war fest „0“);
  Karte „Challenge bestanden“ zeigt die Quote des letzten Laufs mit Challenge

### 23:18 – Evaluations-Ergebnis eingetragen
- `README.md`, `PRESENTATION.md` – Parser-Evaluation: 108/108 Felder, 6/6 Fälle (mit Hinweis: kleiner, selbst geschriebener Test)

### 23:20 – A: .env.example, B: Parser-Evaluation, C: Präsentation („mach du“)
- `backend/.env.example`, `frontend/aperture/.env.example` (neu) – Vorlagen ohne echte Werte
- `frontend/aperture/.gitignore` – Ausnahme `!.env.example`, damit die Vorlage committet wird (echte `.env.local` bleibt ignoriert)
- `backend/eval/__init__.py`, `backend/eval/parser_eval.py` (neu) – 6 Test-Strategien (Referenz, USDJPY,
  Englisch + andere Zeitzone, fehlende Werte + RSI-Filter, nicht unterstützter Markt, Prompt Injection),
  Feld-für-Feld-Vergleich, Ergebnis in `backend/eval/parser_eval_results.json`
- `PRESENTATION.md` (neu) – Gerüst nach SCR + 6 Pflichtpunkten, Demo-Ablauf, Ethik, vorbereitete Antworten

### 23:15 – README ergänzt
- `README.md` – Features (Backtest-Dashboard, Grundlage-/Auswertungs-Karte, gespeicherte Läufe),
  Ergebnis-Tabelle (Wochentag-Auswertung), „What's next“ (Live-Kerzen, Regime-Filter, Musteranalyse mit
  Out-of-Sample-Prüfung, LLM-Erklärung, Parametervergleich …)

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
