# Von Claude geschriebener oder geänderter Code

Damit ich (Janne) nachvollziehen kann, was ich selbst gebaut habe und was ich mir noch genau
anschauen und verstehen muss. Neueste Einträge oben. Jeder Eintrag: Datei – was – warum.

## 27.11.2026

## 20.12.2026

### – Signal-Erkennung (Live, ohne Ausführung)

- `backend/services/ctrader.py` – **GEÄNDERT**: `get_trendbars()` Periodformat korrigiert (`M_5`
  statt `M5`). **NEU**: `get_candles_df(symbol, count)` – M5-Kerzen als pandas DataFrame, selbes
  Format wie historische Daten (Preise / 100000, UTC-Index).
- `backend/main.py` – **NEU**: `GET /signals/scan` – lädt aktive Strategie des Users, holt
  Live-Kerzen per cTrader, ruft `evaluate_days()` auf → Signal pro Session (waiting/open/traded/filtered).
- `frontend/aperture/app/components/trading/TradingDashboard.tsx` – **GEÄNDERT**: Signale-Sektion
  unter Live-Preise (Statusfarben, Richtung, Entry/Stop/Target, Range, R-Ergebnis).
- `domain/signals.py` war bereits vorhanden (aus früherer Arbeit); wird jetzt erstmals live genutzt.

### – Journal Auto-Import (cTrader Deals)

- `backend/services/ctrader.py` – **NEU**: `get_deals_for_journal(days=30)` – Deals der letzten
  30 Tage holen, nach Position gruppieren, als Journal-Einträge aufbereiten (Entry/Exit/P&L).
  Timeout-Fehlerbehandlung verbessert (30s statt 15s, `TimeoutError` abgefangen).
  Robusterer `get_account()` (kein `KeyError` mehr bei fehlender Balance).
- `backend/main.py` – **NEU**: `POST /journal/import-deals` – Deals holen, Duplikate per
  `ctrader:<positionId>`-Tag erkennen, neue Trades als Journal-Einträge anlegen.
- `frontend/aperture/app/components/journal/JournalWorkbench.tsx` – **GEÄNDERT**: Import-Button
  „cTrader Import" neben „+ Neuer Trade", Statusmeldung (importiert/übersprungen/fehlgeschlagen).
- `frontend/aperture/app/components/trading/TradingDashboard.tsx` – **GEÄNDERT**: `Promise.allSettled`
  statt `Promise.all` für robustere Fehlerbehandlung (Markt geschlossen → Teildaten statt Crash).

### – Trading Dashboard (Frontend)

- `frontend/aperture/app/trading/page.tsx` – **NEU**: Trading-Seite mit Auth-Check und AppShell.
- `frontend/aperture/app/components/trading/TradingDashboard.tsx` – **NEU**: Live-Dashboard mit
  Kontostand (Balance, Equity, Margin, P&L), Live-Preise (GBPJPY, XAUUSD mit Bid/Ask/Spread),
  offene Positionen (Tabelle mit Symbol, Richtung, Entry, SL, TP, P&L). Auto-Refresh alle 10s.
  Fehlerbehandlung mit Retry-Button.
- `frontend/aperture/app/components/NavTabs.tsx` – „Trading"-Tab in Navigation hinzugefügt.
- `backend/main.py` – `dotenv.load_dotenv()` beim Start, damit .env automatisch geladen wird.

## 19.12.2026

### – cTrader MCP-Client (Umbau: Socket → HTTP)

- `backend/services/ctrader.py` – **KOMPLETT NEU**: Statt eigenem SSL-Socket-Client + Protobuf
  jetzt schlanker HTTP-Client, der den **cTrader MCP Server** (mcp.ctrader.com) über JSON-RPC
  anspricht. Keine zusätzlichen Pakete nötig (nur `urllib`). Automatisches Session-Management
  (initialize + Session-ID). Funktionen: `get_account()`, `get_price()`, `get_positions()`,
  `get_deals()` (NEU, für Journal-Import), `get_order_history()` (NEU), `get_symbols()` (NEU),
  `get_trendbars()` (NEU), `place_order()`, `close_trade()`, `close_position()`.
  Env: `CTRADER_MCP_URL`, `CTRADER_MCP_TOKEN` (statt 5 alter Variablen).
- `backend/main.py` – Neuer Endpoint `GET /trading/deals` (für Journal-Import).
  Order-Endpoint angepasst: nutzt jetzt cTrader-Volume (lots × lotSize × 100) + relative Stop/TP.
- `backend/.env.example` – Alte cTrader-Variablen (CLIENT_ID etc.) durch MCP-Variablen ersetzt.

### – cTrader Open API (veraltet, ersetzt durch MCP-Client oben)

- Alte Version: SSL-Socket-Client mit Protobuf, benötigte `ctrader-open-api`-Paket.
  Ersetzt weil MCP-HTTP einfacher, keine Protobuf-Abhängigkeit, und FTMO-Token direkt nutzbar.

### – OANDA API-Anbindung (Trading-Modul)
- `backend/services/oanda.py` – **NEU**: OANDA REST API v20 Client. Funktionen: `get_account()`
  (Kontostand, Margin, P&L), `get_price()` (Bid/Ask), `get_positions()` (offene Positionen),
  `get_trades()` (offene Trades mit SL/TP), `place_order()` (Market Order), `close_trade()`,
  `close_position()`. Symbol-Mapping Aperture→OANDA (GBPJPY→GBP_JPY). Verwendet nur
  `urllib.request` (keine zusätzlichen Pakete). Env: `OANDA_API_KEY`, `OANDA_ACCOUNT_ID`,
  `OANDA_ENV` (practice/live).
- `backend/main.py` – 6 neue Endpoints unter `/trading/`:
  - `GET /trading/account` – Kontoübersicht
  - `GET /trading/positions` – offene Positionen
  - `GET /trading/trades` – offene Trades mit SL/TP
  - `GET /trading/price/{symbol}` – aktueller Bid/Ask
  - `POST /trading/order` – Order mit Risk-Engine (berechnet Lots aus Balance × Risiko ÷ Stop × Pip-Wert)
  - `POST /trading/close` – Trade/Position schließen
  Die Order-Route nutzt `domain/risk.py` und `domain/instruments.py` für die Lotberechnung.
- `backend/.env.example` – OANDA-Variablen hinzugefügt.

## 02.12.2026

### – Chart-Analyse: Coach statt Gatekeeper
- `backend/services/llm.py` – Prompt komplett umgebaut: statt JA/NEIN-Entry jetzt
  Marktstruktur-Erklärung, Zonen-Beschreibung, Long- UND Short-Szenario, persönlicher
  Tipp mit Begründung. Ziel: Trader soll den Chart verstehen lernen, nicht blind folgen.
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – Formatierung angepasst:
  Szenarien blau, Tipp grün mit Trennlinie, Warnungen amber.

## 30.11.2026

### – Chart-Analyse im Prep (AI-Copilot)
- `backend/services/llm.py` – Neue `analyze_chart()` Funktion: bekommt TradingView-Screenshot
  + Prep-Kontext (Bias, Asia-Range, Tagesphase) und gibt eine kurze Analyse zurück. Nutzt
  GPT-5 Mini Vision mit Trendflow-Strategie-Regeln als System-Prompt (OBs, FVGs, Key Levels,
  Killzones). Antwortet auf Deutsch, max. 3-4 Sätze, direkt und konkret.
- `backend/main.py` – Neuer Endpoint `POST /prep/analyze-chart` mit `ChartAnalysisRequest`
  (image, symbol, bias, asia_high, asia_low, phase, phase_warning).
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – Neue `ChartAnalysis`-Komponente:
  Paste-Bereich für TradingView-Screenshots, sendet an Backend mit vollem Prep-Kontext,
  zeigt LLM-Analyse inline an. Immer sichtbar zwischen Guidance-Banner und aktuellem Step,
  solange Prep läuft (nicht bei "Kein Trade" oder "Trade läuft").

### – Deployment-Vorbereitung (Vercel + Render)
- `backend/requirements.txt` – NEU: Dependencies für Render (kann kein uv/pyproject.toml).
- `backend/main.py` – CORS-Origins jetzt über `CORS_ORIGINS` Env-Variable steuerbar
  (kommagetrennt, default localhost:3000). Vercel-Domain dort eintragen.
- `backend/.env.example` – `CORS_ORIGINS` Feld hinzugefügt.

### – Auth-Lockdown: Nur erlaubte E-Mails können sich einloggen
- `backend/services/auth.py` – `ALLOWED_EMAILS` aus Env-Variable (kommagetrennt).
  Wenn gesetzt, prüft `get_current_user()` nach JWT-Validierung die E-Mail gegen
  die Allowlist. Nicht erlaubte User bekommen HTTP 403. Leer = alle erlaubt (Entwicklung).
- `backend/.env.example` – `ALLOWED_EMAILS` Feld hinzugefügt mit Erklärung.

### – Prep: Zeitabhängige Guidance (worauf achten je nach Tageszeit)
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – Neue `getTimeGuidance(hour)`-
  Funktion mit 5 Phasen: Asia (01–09, "Bias steht noch nicht fest"), London (09–13,
  "Asia-Bias am zuverlässigsten"), Mittag (13–15, "Markt oft ruhig"), US (15–20,
  "Asia-Bias gilt kaum noch – London-Move als Referenz"), Spät (20+, "größere Spreads").
  Jede Phase liefert: Bias-Quelle, Chart-Fokus-Tipps, Zonen-Tipps, optionale Warnung.
  Banner über den Steps zeigt aktuelle Phase + Bias-Quelle + Warnung. Steps 1 (Chart öffnen),
  3 (Bias) und 4 (Zone) bekommen phasenspezifische Hinweise in den Instruktionen.

### – Prep: Zeit-Logik entfernt, marktbasiert umgebaut
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – Komplett umgeschrieben.
  `SessionConfig` → `MarketConfig` (ohne startHour/endHour/prepMinutesBefore/timeLabel).
  `suggestedSession()` und tooEarly/tooLate-Warnungen entfernt. Markt-Auswahl jetzt:
  „Welchen Markt willst du heute traden?" mit GBPJPY + XAUUSD Karten, ohne Zeitempfehlung.
  Alle marktspezifischen Werte (pipMultiplier, maxStopPips, Ranges) bleiben erhalten.
  CalcPanel, ScreenshotPaste und ChartPaste unverändert übernommen.

### – Journal: Markt-Filter für Kalender, Stats und Trade-Liste
- `frontend/aperture/app/components/journal/JournalCalendar.tsx` – Neuer `filter`-Prop
  (default "Alle"), filtert Einträge nach Symbol bevor dayMap berechnet wird.
- `frontend/aperture/app/components/journal/JournalWorkbench.tsx` – `marketFilter`-State
  mit Toggle-Buttons (Alle / GBPJPY / XAUUSD). Stats, Kalender und Trade-Liste nutzen
  alle den gefilterten Datensatz. Leerzustand zeigt passende Meldung pro Filter.

## 23.11.2026

### – Trendflow-Indikator: Push-Alerts bei Zone-Berührung
- `tradingview/trendflow.pine` – Alerts hinzugefügt für OBs, FVGs und Vortag Hoch/Tief.
  Neues `touched`-Feld in OB- und FVG-Typen, feuert `alert()` nur beim ersten Berühren
  einer Zone (nicht bei Mitigation/Durchbruch). Neue Einstellungs-Gruppe "Alerts" mit
  Ein/Aus-Schaltern. `alert.freq_once_per_bar` verhindert Spam. User muss in TradingView
  einmal "Add Alert → Trendflow → Any alert() function call" setzen, dann kommen Push-
  Notifications auf die TradingView-App.

### – Chart-Parser: Prompt verbessert (Bias + Preise zuverlässiger)
- `backend/services/llm.py` – `parse_chart_screenshot()` Prompt komplett überarbeitet:
  Bias darf NIEMALS null sein (immer long/short Einschätzung abgeben), Preise sollen
  anhand der Y-Achse geschätzt werden statt null. `detail: "high"` für bessere Bildqualität.
  Klare Anweisungen wo Asia-Session im Chart zu finden ist.

## 19.11.2026

### – Journal: Kalenderübersicht (wie FTMO MetriX)
- `frontend/aperture/app/components/journal/JournalCalendar.tsx` – NEU: Monatskalender-
  Komponente, gruppiert Journal-Einträge nach Datum, zeigt pro Tag P&L (grün/rot) und
  Trade-Anzahl. Header mit Monatsstatistik (Gesamt-P&L + Handelstage), Navigation
  (Monat vor/zurück, Heute-Button), aktueller Tag hervorgehoben. Rein Frontend, keine
  neue API nötig – nutzt bestehende Einträge aus GET /journal.
- `frontend/aperture/app/components/journal/JournalWorkbench.tsx` – Import + Kalender
  zwischen Stats-Leiste und Trade-Liste eingefügt.

## 18.11.2026

### – Session Prep: Chart-Screenshot-Paste für Asia-Range + Bias (Steps 2+3)
- `backend/services/llm.py` – NEU: `parse_chart_screenshot()` + `CHART_PARSER_TOOL` –
  sendet TradingView-Screenshot an GPT-5 Mini Vision, extrahiert Asia-Hoch, Asia-Tief,
  Asia-Open, Asia-Close und Bias (long/short). Tool-Call mit festem Schema.
- `backend/main.py` – NEU: `POST /prep/parse-chart` Endpoint, nimmt `{image, symbol}`,
  gibt erkannte Chart-Daten zurück. Import `parse_chart_screenshot` hinzugefügt.
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – NEU: `ChartPaste`-Komponente,
  wird in Schritt 2 (Asia-Range ablesen) und Schritt 3 (Bias bestimmen) angezeigt.
  TradingView-Screenshot per ⌘V → LLM liest Hoch/Tief/Bias → füllt Felder automatisch.
  Manuell tippen bleibt möglich.

## 12.11.2026

### – Session Prep: Screenshot-Paste + Order-Bewertung
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – NEU im Einstiegs-Schritt:
  MetaTrader-Screenshot per ⌘V einfügen → LLM liest Entry, Stop, Richtung, Lots, TP aus →
  füllt die Felder automatisch → Rechner berechnet optimale Werte → blaue Vergleichsbox
  zeigt Abweichungen ("Deine Order vs. Empfehlung": zu viele Lots, falscher TP usw.).
  Funktioniert auch ohne Screenshot – manuelle Eingabe weiterhin möglich.

### – Session Prep: Zwei Sessions + Auto-Rechner mit Live-Kursen
- `backend/main.py` – NEU: `GET /quote/{symbol}` Endpoint. Holt aktuellen Kurs via yfinance,
  berechnet Pip-Wert in EUR (über EURUSD-Kurs). Gibt price, pip_value_eur, spread_pips, digits zurück.
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – Komplett umgebaut:
  - Session-Auswahl: GBPJPY London Morning (09–11:30) + XAUUSD US Session (17–19 Uhr)
  - Automatische Empfehlung basierend auf Uhrzeit
  - **Auto-Rechner**: Bei Eingabe von Entry + Stop berechnet automatisch: Stop in Pips, Lots,
    Take Profit, Risiko in EUR. Nutzt Live-Pip-Wert vom Backend (nicht hardcoded).
  - Validierung: Stop-Richtung, Max-Pips, Risiko-Limit
  - Grüne Zusammenfassungsbox mit exakten MetaTrader-Werten (Buy/Sell X Lots, SL, TP)
  - Live-Kurs im Header neben dem Symbol
  - Farbschema: Fuchsia für GBPJPY, Amber für Gold

## 10.11.2026

### – Session Prep: Morgen-Checkliste für Trendflow-Strategie
- `frontend/aperture/app/prep/page.tsx` – NEU. Route /prep mit Auth-Check (wie andere Seiten).
- `frontend/aperture/app/components/prep/PrepChecklist.tsx` – NEU. Interaktive 10-Schritt-
  Checkliste für die London-Morgensitzung (GBPJPY 09:00–11:30). Schritt für Schritt durch-
  klickbar: Chart öffnen → Asia-Range ablesen (mit Auto-Berechnung der Range in Pips) →
  Bias bestimmen → Zone suchen → Retest abwarten → Stop berechnen → Lots berechnen →
  TP berechnen → Order aufgeben → Warten/Schließen. Bei Nicht-Erfüllung (Range zu
  groß/klein, keine Zone, kein Retest) → „Kein Trade heute" mit Disziplin-Hinweis.
  Zeigt Uhrzeit-Warnung (zu früh / zu spät), Fortschrittsbalken, Zusammenfassung
  aller Werte am Ende.
- `frontend/aperture/app/components/NavTabs.tsx` – Prep-Tab zwischen Dashboard und Journal
  eingefügt.

## 09.11.2026

### – Aperture-Umbau: Journal-Tab + Navigation aufgeräumt
- `frontend/aperture/app/components/NavTabs.tsx` – Tabs auf 4 reduziert: Dashboard, Journal,
  Strategien, Backtest. Entfernt: Heute, Muster, Suche, Evolution, Copy-Check.
- `frontend/aperture/app/journal/page.tsx` – NEU. Neue Route /journal mit Auth-Check.
- `frontend/aperture/app/components/journal/JournalWorkbench.tsx` – NEU. Trading-Journal:
  Screenshot per Cmd+V einfügen (Clipboard API), Trade-Formular (Symbol, Richtung, Lots,
  Entry/Stop/Target/Exit, R-Ergebnis, P/L, Notizen), Upload zu Supabase Storage,
  Trade-Liste mit Expand/Collapse, Stats (Winrate, Ø R, Trades).
- `backend/main.py` – Journal-Endpoints: POST/GET/PATCH/DELETE /journal. CRUD für
  journal_entries-Tabelle in Supabase.
- `supabase/schema.sql` – journal_entries-Tabelle + RLS-Policies. Screenshot als base64 data URL
  direkt in der Spalte `screenshot` (text) – kein separater Storage-Bucket nötig.

- `backend/services/llm.py` – `parse_trade_screenshot()`: Sendet Screenshot (data URL) an
  LLM (GPT-5 Mini via OpenRouter, Vision), extrahiert Trade-Daten (Symbol, Richtung, Lots,
  Entry, Stop, Target, Exit, P/L) als JSON per Tool Call.
- `backend/main.py` – `POST /journal/parse-screenshot`: Nimmt base64-Bild entgegen, gibt
  erkannte Trade-Felder zurück.
- `frontend/aperture/app/components/journal/JournalWorkbench.tsx` – Nach Cmd+V wird der
  Screenshot automatisch an den Parser geschickt, Felder werden vorgefüllt. Anzeige
  "Screenshot wird analysiert…" während des Parsens.
- `frontend/aperture/app/components/backtests/BacktestWorkbench.tsx` – Hinweis-Banner wenn
  Kursdaten für Märkte fehlen (prüft /instruments Endpoint). Zeigt welche Märkte betroffen sind
  und Link zu histdata.com.

### – Chart-Bug fix + Trendflow-Strategie-Dokument
- `frontend/aperture/app/components/live/LiveChart.tsx` – Key Levels und Order Blocks aus der
  Y-Achsen-Skalierung entfernt. Die Linien werden weiterhin gezeichnet, zwingen aber nicht mehr
  die Achse auf → Kerzen sind wieder sichtbar wenn Levels weit vom Preis entfernt liegen.
- `tradingview/trendflow-strategie.md` – NEU. Strategie-Dokument für die Trendflow GBPJPY
  Strategie: Asia-Bias + Zone-Entry (OB/FVG) in der London-Killzone. Kann als Vorlage für den
  LLM-Parser in Aperture dienen oder direkt als Referenz-Dokument.

## 08.11.2026

### – Alert-Skript: macOS Push-Benachrichtigungen für Trading-Signale
- `backend/alert.py` – NEU. Standalone-Skript, läuft im Terminal, checkt alle 30s den Markt via
  yfinance. Sendet native macOS-Benachrichtigungen bei: Spanne fertig, Ausbruch erkannt (mit
  Entry/Stop/Target/Lots/Risiko), kein Trade. Konfigurierbar: Session (morgen/abend), Symbol,
  Kontogröße, Risiko-%. Nutzt die bestehende domain/-Logik (ranges, backtest, risk).
- `backend/domain/instruments.py` – GBPJPY hinzugefügt (Symbol-Literal + Instrument-Eintrag:
  pip=0.01, digits=3, cost=1.5 Pips, Yahoo=GBPJPY=X).

### – TradingView Pine Script: Trendflow-Indikator
- `tradingview/trendflow.pine` – NEU. Pine Script v6 Indikator für TradingView mit:
  - **Killzones**: Asia (00:00–08:00), London (08:00–12:00), New York (13:00–17:00) als farbiger
    Hintergrund (Europe/Berlin Zeitzone).
  - **Order Blocks**: erkennt bullish/bearish OBs live, Rechtecke auf dem Chart, mitigierte
    optional ausblenden oder gestrichelt anzeigen. Einstellbar: Impulse-Ratio, max. Anzahl.
  - **Fair Value Gaps**: 3-Kerzen-Lücken, Rechtecke, gefüllte optional ausblenden.
  - **Key Levels**: Vortag + Vorwoche Hoch/Tief als horizontale Linien.
  Alle Farben, Anzahl und Sichtbarkeit über TradingView-Einstellungen konfigurierbar.

### – Zonen-Erkennung: Order Blocks, FVGs, Key Levels
- `backend/domain/zones.py` – NEU. Reines Python (domain/), erkennt drei Zonen-Typen:
  - **Order Blocks**: letzte Gegenkerze vor einem starken impulsiven Move (min. 2x Kerzengröße).
    Bullish OB = bearische Kerze vor starkem Anstieg, Bearish OB = umgekehrt. Erkennt ob mitigiert.
  - **Fair Value Gaps (FVGs)**: 3-Kerzen-Muster wo Kerze 1 und 3 sich nicht überlappen (Preis-Lücke).
  - **Key Levels**: Vortag Hoch/Tief + Vorwoche Hoch/Tief.
- `backend/services/live.py` – Import `detect_all_zones`, Aufruf in `live_view()`.
  Neues `zones`-Objekt in der API-Antwort mit `order_blocks`, `fvgs`, `key_levels`.
- `frontend/aperture/app/components/live/LiveChart.tsx` – Neue Typen (`ZoneOrderBlock`, `ZoneFVG`,
  `ZoneKeyLevel`, `ChartZones`), neue Layer-Keys (`orderBlocks`, `fvgs`, `keyLevels`), neues
  `chartZones`-Prop. Rendert OBs als Rechtecke (blau=bullish, rot=bearish, gestrichelt=mitigiert),
  FVGs als halbtransparente Bereiche (cyan=bullish, orange=bearish), Key Levels als horizontale Linien
  (gelb=Tages-, lila=Wochen-Levels).
- `frontend/aperture/app/components/today/TodayWorkbench.tsx` – `ChartZones`-Typ importiert,
  `zones`-Feld im LiveData-Typ, `chartZones={data.zones}` an LiveChart weitergegeben.

## 30.10.2026

### – Live-Chart im Heute-Tab
- `app/components/today/TodayWorkbench.tsx` – LiveChart-Komponente eingebaut. Zeigt Candlestick-Chart
  mit Strategie-Overlays (Spanne, Trigger, Trade-Zonen) direkt unter den Session-Cards. Zeitraum
  (Sitzung/1d/3d/Alle) und Timeframe (1m/5m/15m/1h) wählbar. Daten kommen vom gleichen `/live`-Endpoint.

### – „Heute handeln"-Tab mit Position-Rechner
- `app/heute/page.tsx` – neue Route `/heute` (Server Component mit Auth-Check)
- `app/components/today/TodayWorkbench.tsx` – Hauptkomponente: zeigt pro Session den Live-Status
  (Spanne, Trigger-Levels, Trade-Richtung, Entry/Stop/Target als konkrete Kurse), dazu Position-Rechner
  (Lotgröße, Risiko in $, PnL). Konto + Risiko-% einstellbar. Auto-Refresh alle 60 s.
- `app/components/NavTabs.tsx` – „Heute"-Tab in die Navigation eingefügt (nach Dashboard).
- `backend/services/live.py` – `session_view` um `account`/`risk_pct` Parameter erweitert.
  Neues `position`-Objekt in der Antwort: Lotgröße, Risiko in $, Pip-Wert, PnL. Nutzt `pip_value_usd`
  aus `domain/risk.py`.
- `backend/main.py` – `/live/{id}` akzeptiert jetzt `account` und `risk_pct` als Query-Parameter.

## 29.10.2026

### – % pro Monat + Win-Rate als Hauptzahlen
- `app/components/search/CandidateCard.tsx` – `simReturn()` liefert jetzt `pctMonth` (% pro Monat).
  Hauptzahl in der Gewinn-Sektion ist jetzt **% / Monat** statt € / Monat. Win-Rate pro Periode sichtbar.
- `app/components/evolve/EvolveWorkbench.tsx` – gleiche Umstellung: % / Monat als Hauptzahl, Win-Rate sichtbar.

## 28.10.2026

### – Suche: Bounce + Pullback Bausteine hinzugefügt
- `backend/domain/search.py` – `BOUNCE_GRID` und `PULLBACK_GRID` (Zeile 90–106): Parameter-Raster
  für die zwei fehlenden Modul-Typen (zone_pips, stop_buffer_pips bzw. breakout_pips, pullback_pips,
  stop-Modus). `base_params` default von 2 auf 4 Bausteine erweitert (breakout, sweep, bounce,
  pullback) → 4.608 statt 1.152 Varianten. `module_of()` und `describe()` für bounce/pullback
  waren bereits vorhanden. Typographische Unicode-Anführungszeichen (aus vorheriger Session) durch
  ASCII ersetzt.

## 26.10.2026

### – Praxis-Zahlen: €/Monat + % p.a. statt Gesamtrendite
- `app/components/search/CandidateCard.tsx` – `simReturn()` rechnet jetzt Jahresanzahl aus dem
  Perioden-Label, zeigt €/Monat (Hauptzahl), % p.a. und % gesamt. Prop-Trader-Perspektive.
- `app/components/evolve/EvolveWorkbench.tsx` – gleiche Umstellung auf €/Monat + % p.a.

### – Bugfix: Übernehmen-Button + Praxis-Zahlen (% Gewinn)
- `app/components/search/CandidateCard.tsx` – Aktivieren-Button bleibt auch nach Speichern sichtbar
  (vorher verschwand er). Neue Sektion „Simulierter Gewinn": zeigt % und € bei 100k Konto, 0,5 % Risiko/Trade.
- `app/components/search/SearchWorkbench.tsx` – `saved` speichert jetzt die Strategy-ID (statt boolean),
  damit `adopt()` nach dem Speichern die existierende Strategie aktiviert statt eine neue anzulegen.
- `app/components/evolve/EvolveWorkbench.tsx` – gleiche Praxis-Zahlen (% Gewinn, € bei 100k) für
  Evolve-Candidates.

### – Schritt 6: Strategie-Erstellen und -Übernehmen im ganzen System
- `app/components/dashboard/Dashboard.tsx` – OnboardingView komplett umgebaut:
  1. „Neue Strategie erstellen"-Karte → Textarea → „Mit KI analysieren" (ruft `/strategies/parse`)
  2. Erkannte Strategie anzeigen (Sessions, unsupported) → „Speichern & aktivieren" (ruft `/strategies` + `/system/activate`)
  3. Bestehende Strategien weiter als Karten mit „Aktivieren"-Button
  4. Drei Schritte (choose → create → parsed) statt nur Strategie-Liste
- `app/components/search/CandidateCard.tsx` – neuer „Übernehmen & aktivieren"-Button neben „Speichern":
  Props `onAdopt`, `adopted`, `busy` erweitert um `"adopt"`-Zustand
- `app/components/search/SearchWorkbench.tsx` – `adopt()`-Funktion: speichert Candidate als Strategie
  UND aktiviert sie sofort, State `adopted` für UI-Feedback
- `app/components/evolve/EvolveWorkbench.tsx` – interne CandidateCard → `EvolveCandidateCard` mit
  „Übernehmen & aktivieren"-Button. `adoptCandidate()` speichert + aktiviert in einem Schritt.
- `app/components/evolve/types.ts` – `EvolveCandidate` um `spec: Record<string, unknown>` erweitert
- `backend/domain/evolve.py` – `spec`-Feld zu Evolve-Candidates hinzugefügt (gleiche Struktur wie
  Search-Candidates: StrategySpec-JSON mit Name, Risk, Sessions, Module). Import von `module_of`.

## 25.10.2026

### – Schritt 3: Neues Dashboard mit aktiver Strategie
- `app/components/dashboard/Dashboard.tsx` – neu: Dashboard-Component mit zwei Zuständen:
  1. Aktive Strategie → Überblick (Name, Kontogröße, Sitzungen, Märkte), Quick-Links, Deaktivieren-Button
  2. Keine Strategie → Onboarding (Strategie aus Liste aktivieren oder neue anlegen)
  Plus: Archiv-Sektion (aufklappbar, zeigt frühere Strategien)
- `app/page.tsx` – umgebaut: alte Stats-Kacheln + LivePanel + Strategie-Link raus, neue Dashboard-Component rein.
  LoginTransition und AppShell bleiben.

### – Schritt 5: Tabs kontextgebunden (aktive Strategie)
- `lib/useActiveStrategy.ts` – neu: Hook, der `GET /system/status` aufruft und drei Zustände liefert
  (loading, none, ok+data). Wird von Backtest und Muster-Explorer genutzt.
- `app/components/backtests/BacktestWorkbench.tsx` – Strategie-Dropdown entfernt, stattdessen
  aktive Strategie automatisch geladen. Kontogröße aus active_strategy übernommen.
  Ohne aktive Strategie → Hinweis + Link zum Dashboard.
- `app/components/patterns/PatternWorkbench.tsx` – gleicher Umbau: Strategie-Dropdown → aktive
  Strategie aus Hook. Sitzungs-Auswahl bleibt (weil eine Strategie mehrere Sitzungen haben kann).
- Search + Evolution nicht geändert (suchen eigenständig, brauchen keine aktive Strategie als Input).

### – Bugfix: Dashboard + Backend robuster
- `app/components/dashboard/Dashboard.tsx` – Fehlerbehandlung: activate() zeigt jetzt Fehlermeldungen,
  loadStatus() fängt nicht-OK-Responses ab, Strategien-Laden mit Fehler-Fallback
- `backend/services/system.py` – `maybe_single()` durch `.execute()` + `data[0] if data else None` ersetzt
  (in get_active, activate, reset). maybe_single() kann bei manchen Supabase-Versionen crashen.
- `PLAN.md` – Ideenliste: trader.dev MCP-Server als mögliche Ergänzung notiert

### – Schritt 1+2: Aktive Strategie als Kern (PLAN.md)
- `PLAN.md` – neu: Umbauplan „Aperture als zusammenhängendes System" (10 Schritte)
- `CLAUDE.md` – Verweis auf PLAN.md hinzugefügt
- `supabase/schema.sql` – neu: `active_strategy` (pro User eine aktive Strategie, PK user_id,
  FK strategy_id, account_size, state jsonb) + `strategy_archive` (archivierte Läufe beim
  Strategiewechsel: activated_at, deactivated_at, final_state, summary); RLS für beide
- `backend/services/system.py` – neu: `get_active` (aktive Strategie + Join auf strategies),
  `activate` (alte archivieren → neue setzen), `reset` (archivieren ohne Nachfolger),
  `get_archive` (Liste mit Strategy-Name/Spec), `update_state` (laufenden Zustand aktualisieren)
- `backend/main.py` – 4 neue Endpoints: `GET /system/status`, `POST /system/activate`,
  `POST /system/reset`, `GET /system/archive`
- `frontend/aperture/app/evolve/page.tsx` – Auth-Check + AppShell wie alle anderen Seiten
- `frontend/aperture/app/components/evolve/EvolveWorkbench.tsx` – Design an restliches Projekt
  angepasst (card-Klasse, weißer Button, Tile, gleiches Farbschema)

### – „KI baut eigene Strategien": Neue Module + Genetischer Algorithmus + Frontend-Tab „Evolution"
- `backend/domain/strategy.py` – neu: `BounceModule` (Mean Reversion an Spanngrenze, zone_pips, stop_buffer_pips),
  `PullbackModule` (Trend-Rücksetzer nach Ausbruch, breakout_pips, pullback_pips); Union `Module` erweitert
- `backend/domain/fastbacktest.py` – Bounce-Simulation (Close nahe Rand → Gegenrichtung), Pullback-Simulation
  (bestätigter Ausbruch + späterer Rücksetzer → Trendrichtung, Ausbruchskerze ausgeschlossen); `params_of` für
  neue Typen; h_entry/l_entry extrahiert und geteilt, doppeltes `valid` entfernt
- `backend/domain/evolve.py` – neu (~440 Zeilen): FilterBank aus Dev-Quantilen, Genome-Datenstruktur, random_genome,
  mutate (target/breakeven/max_stop/filter/module_param/range), crossover, fitness (t-Stat mit Strafen),
  evolve()-Hauptschleife (Turnier, Elite, Frischblut 10 %, Val-Prüfung Top 20); describe_genome; __main__-Block
- `backend/services/evolve.py` – neu: Hintergrund-Job wie search.py (EvolveJob, start/get/latest, Thread, Progress)
- `backend/main.py` – `POST /evolve`, `GET /evolve/latest`, `GET /evolve/{job_id}`; EvolveRequest-Modell
- `backend/domain/search.py` – KIND_LABEL erweitert: bounce → „Abpraller", pullback → „Rücksetzer"
- `frontend/aperture/app/components/NavTabs.tsx` – Tab „Evolution" hinzugefügt
- `frontend/aperture/app/components/search/types.ts` – Candidate.kind um „bounce" | „pullback" erweitert
- `frontend/aperture/app/components/evolve/types.ts` – neu: EvolveCandidate, GenHistory, EvolveJob
- `frontend/aperture/app/components/evolve/FitnessChart.tsx` – neu: SVG-Diagramm best_t + avg_t pro Generation
- `frontend/aperture/app/components/evolve/EvolveWorkbench.tsx` – neu: Haupt-UI (Markt-Auswahl, Parameter,
  Start-Button, Fortschrittsbalken mit Animation, Fitness-Chart, Statistik-Kacheln, Verdict-Banner,
  Kandidaten-Karten mit Dev/Val-Vergleich, Filter-Anzeige, Kind-Farben für alle 4 Typen)
- `frontend/aperture/app/evolve/page.tsx` – neu: Seiten-Route für Evolution-Tab

## 22.10.2026

### 23:09 – B · Signal-Prüfer / Tab „Copy-Check“ („wir machen a und b“ – B zuerst, A wartet auf scikit-learn)
- `backend/domain/signal_check.py` – neu: `ProviderTrade`, `Finding`, `SignalReport`; `_max_drawdown`, `_streaks`,
  `_martingale` (Lots nach Verlust vs. Gewinn, Sprünge ≥ 1,5×), `_grid` (gleichzeitig offene Positionen),
  `_monte_carlo` (Reihenfolge mischen → Drawdown; Ziehen mit Zurücklegen → Endergebnis), `check_provider` (Z. 159:
  Kennzahlen, t-Wert + Zufallschance, Monate, Klumpen, Warnsignale, Ampel-Urteil)
- `backend/services/signal_import.py` – neu: CSV einlesen (Trennzeichen automatisch), Spalten über Synonyme erkennen
  (Myfxbook, MQL5 mit zwei „Time“-Spalten, cTrader …), Zahlen „1.234,56“/„$-12.50“, Zeiten „2024.03.12 14:05“,
  Einzahlungs-/Balance-Zeilen raus (in „Type“ oder „Action“), Kommission/Swap dazurechnen, eigene Zuordnung möglich
- `backend/main.py` Z. 205 ff.: `POST /signal-check` (CSV-Text, Startkapital, optional Zuordnung; 422 mit Spaltenliste,
  wenn Pflichtspalten fehlen) – nichts wird gespeichert
- `frontend/aperture/app/signals/page.tsx`, `app/components/signals/` (`types.ts`, `SignalWorkbench.tsx`) – neu:
  Drag-&-Drop-Upload, Startkapital, Spalten-Zuordnung zum Ändern, Ampel mit leuchtender Lampe, Kennzahl-Kacheln,
  Warnsignal-Karten, Kontoverlauf (EquityChart), Monatsbalken, Monte-Carlo-Histogramm; Tab „Copy-Check“ in `NavTabs.tsx`
- Geprüft mit 3 erzeugten Exporten: Myfxbook-Stil solide (grün, t 4,56), MQL5-Stil Martingale (rot: Martingale,
  kleine Gewinne/große Verluste, kein Vorteil), cTrader-Stil Zufall (rot: kein Vorteil); Sichtprüfung über temporäre
  Seite `app/auth/preview-signals` (gelöscht); Fehler behoben: Einzahlung bei Myfxbook wurde als Trade gezählt

### 18:29 – Neue Märkte: Nasdaq 100 + Silber („ja mach A“ – Daten NSXUSD + XAGUSD von Janne geladen)
- `backend/domain/instruments.py` – neu: alle Märkte an einer Stelle (Pip-Größe, Einheit, Nachkommastellen,
  Kosten, Yahoo-Ticker, Pip-Wert, passende Zeitpläne); GBPUSD, USDJPY, XAGUSD, NSXUSD + vorbereitet XAUUSD,
  SPXUSD, GRXEUR; `cost_in_pips` (Indizes/Metalle: Kosten in Basispunkten vom Kurs)
- `backend/domain/ranges.py` (PIP_SIZE aus instruments), `strategy.py` (Symbol-Liste), `risk.py` (Pip-Wert je Markt)
- `backend/services/market_data.py` – `available_years`, `load_candles` überspringt fehlende Jahre
- `backend/domain/backtest.py` – `cost_pips=None` = Standardkosten je Markt (vom Einstiegskurs)
- `backend/domain/search.py` – neue Zeitpläne `dax_open`, `us_orb` (erste 30 Min US), `us_power`; `grid_setup`:
  Nicht-Devisen skaliert nach Ø Tagesspanne, Spanne relativ (Filter `feat_range_rel`), ohne feste Stop-Grenze;
  Filter-Stufe behält Basis-Filter; Kosten-Faktor statt fester Pips; `extra_filters`, Einheit in `describe`
- `backend/services/search.py` – Zeitpläne je Markt, `cost_factor`; `services/backtests.py` – `cost_pips` optional
- `backend/main.py` – `GET /instruments`, `SearchRequest(symbols: Symbol, cost_factor)`, Prüfung auf Kursdaten
- `backend/services/live.py` – alle Märkte, Yahoo-Ticker aus der Konfiguration, `instrument_json`, Kurse im Status
  mit den Nachkommastellen des Marktes; `services/replay.py` – Zeitraum aus den vorhandenen Jahren je Markt
- `backend/services/prompts.py` – Parser kennt die neuen Märkte (Evaluation weiter 108/108)
- Frontend: `strategies/types.ts` (`Symbol`, `MARKETS`, `marketLabel`, `InstrumentInfo`), `StrategyForm.tsx`
  (Markt-Auswahl), `LiveChart.tsx` (Größe/Nachkommastellen vom Markt), `LivePanel.tsx` (Marktnamen, `instrument`),
  `BacktestWorkbench.tsx`/`types.ts`/`BasisCard.tsx` (Kosten leer = Standard je Markt), Suche (`SearchWorkbench.tsx`
  Märkte von `/instruments` + Kosten-Faktor, `CandidateCard.tsx`, `types.ts`)
- Ergebnis Suche NSXUSD + XAGUSD (6.198 Varianten, Zufallsgrenze t ≈ 4,18): Nasdaq US-Eröffnung (30-Min-Ausbruch)
  dev +0,137 R (t 2,65) → val +0,074 R; Nasdaq Europa → NY-Öffnung dev +0,126 R → val +0,155 R. Endtest nicht
  ausgeführt (bewusst für Janne). Silber ohne haltenden Kandidaten.

### 17:59 – A2-Baustein Sweep-Umkehr („ja bau den A2-Baustein für die Suche“)
Regel (Standard-Definition, PDF-Wortlaut konnte nicht gelesen werden): im Einstiegsfenster mind. `sweep_pips` über Hoch
(unter Tief), danach Schluss zurück in der Spanne → Gegenrichtung zum Schlusskurs; Stop `stop_buffer_pips` hinter dem
Extrem seit Einstiegsbeginn; bei Sweep auf beiden Seiten zählt zuerst das Hoch.
- `backend/domain/strategy.py` Z. 23–48: `SweepModule`, `_module_type` + `Module` (Discriminated Union; ohne "type" →
  Ausbruch, alte Strategien bleiben gültig); `SessionRule.module: Module`
- `backend/domain/backtest.py` Z. 106: `find_sweep_entry`; Z. 131: `entry_and_stop` (Einstieg + Stop für beide Bausteine
  an EINER Stelle); `run_backtest` nutzt es (Z. 238)
- `backend/domain/signals.py` Z. 80, `backend/services/live.py` Z. 143: ebenfalls `entry_and_stop`; Live-Linien und
  Status-Text für den Sweep („Wartet auf Sweep: über … → Short, unter … → Long“)
- `backend/domain/fastbacktest.py` – `Params.kind/sweep_pips/stop_buffer_pips` (Z. 62), vektorisierter Sweep (Z. 142),
  `params_of` für beide Bausteine; Testblock jetzt 10 Varianten (4× A2) – alle Trade für Trade identisch
- `backend/domain/search.py` – `SWEEP_GRID` (576 Kombis/Zeitplan, Z. 73), `KIND_LABEL`, `base_params(kinds)`,
  `module_of`, `describe`/`to_spec`/`evaluate` für beide; Gruppen + Kandidaten mit `kind`
- `frontend/.../strategies/types.ts` Z. 24–45: `SweepModule`, `StrategyModule`, `isSweep`, `defaultModule`
- `frontend/.../strategies/StrategyForm.tsx` Z. 225 ff.: Umschalter A1/A2 mit eigenen Feldern
- `frontend/.../backtests/BasisCard.tsx`: Regeltext für A2; `live/LiveChart.tsx`: Was-wäre-wenn nur für A1;
  `search/types.ts` + `CandidateCard.tsx`: Abzeichen „A1 Ausbruch“/„A2 Sweep-Umkehr“; `SearchWorkbench.tsx`: Texte
- Geprüft: Schema (ohne type → A1, ungültig → abgelehnt), Parser 108/108, Backtest/Replay/Live mit A2-Strategie
  konsistent; Suche jetzt 15.414 Varianten in ~62 s, Zufallsgrenze t ≈ 4,39. Auffällig: A2 GBPUSD Morgensitzung
  dev +0,335 R (t 2,63) → val −0,203 R („zerfällt“)

### 17:49 – Strategie-Suche: schneller Backtest, Such-Engine, Tab „Suche“ („ja leg los mit a, b und c … schön optisch mit animationen“)
- `backend/domain/fastbacktest.py` – neu, **a**: vektorisierter Backtest. `Timing`/`DayGrid`/`Params` (Z. 24–60),
  `build_grid` (Z. 68: Tage × 5-Min-Slots einmal pro Zeitplan), `simulate` (Z. 117: alle Tage gleichzeitig, Schleife
  nur über ~30 Slots – gleiche Regeln wie `run_backtest`), `summarize` (Z. 207), `timing_of`/`params_of`;
  Testblock vergleicht 6 Varianten Trade für Trade mit `run_backtest`: identisch, 3 ms statt ~1,7 s
- `backend/domain/search.py` – neu, **b**: `TIMINGS` (6 Zeitpläne, Z. 47), `GRID` (576 Parameter-Kombis, Z. 56),
  `candidate_filters` (Grenzen nur aus dev, Z. 79), `run_search` (Z. 168: Basis → Filter für Top 30 → Prüfung der
  Top 40 auf val, verteilt auf Märkte/Zeitpläne, doppelte Varianten entfernt), Zufallsgrenze √(2·ln N),
  Urteil hält/schwach/zerfällt, `to_spec` (Kandidat → StrategySpec), `evaluate` (Endtest)
- `backend/services/search.py` – neu: Hintergrund-Job im Thread (`Job`, `start_search`, `get_job`, `latest_job`,
  `run_holdout` – Endtest wird gemerkt), Raster-Cache, gleichmäßige Punkt-Stichprobe für die Grafik
- `backend/main.py` Z. 159–190: `POST /search`, `GET /search/latest`, `GET /search/{id}`,
  `POST /search/{id}/holdout/{candidate_id}`; Imports `Literal`, `Field`
- `frontend/aperture/app/globals.css` – Animationen `shimmer`, `dot-in`, `scan`, `ping-slow` + prefers-reduced-motion
- `frontend/aperture/app/search/page.tsx`, `app/components/search/` (`types.ts`, `SearchWorkbench.tsx`,
  `ScatterPlot.tsx`, `CandidateCard.tsx`) – neu, **c**: Kopf mit schwebenden Lichtern + Datensplit-Leiste,
  Ablauf-Schritte mit pulsierendem aktiven Schritt, Fortschrittsbalken mit Schimmer, hochzählende Zahlen,
  Punktwolke (Punkte poppen auf, Radar-Scan, steigende „Zufallsgrenze“), Ergebnis-Kacheln, ehrlicher Hinweis,
  Kandidaten-Karten (Suche/Prüfung/Endtest, Jahres-Balken, Endtest mit Bestätigungsdialog, „Als Strategie speichern“)
- `frontend/aperture/app/components/NavTabs.tsx` – Tab „Suche“
- Sichtprüfung über eine temporäre Seite `app/auth/preview-search` mit echten Suchdaten (danach gelöscht);
  dabei behoben: Hydration-Warnung (Koordinaten gerundet), leerer Streifen unter der Grafik, „2023–2100“
- Ergebnis: 8.502 Varianten in ~25 s (erste Suche ~55 s inkl. Raster), Zufallsgrenze t ≈ 4,25, bester t 2,99;
  4 von 12 Kandidaten halten auf 2020–22; Endtest Kandidat 1 (USDJPY NY-Öffnung): +0,018 R, t 0,16

### 16:25 – Filter auch in Live-Ansicht und Replay („Erledige diese Aufgabe hier: Filter-Bausteine in Live-Ansicht und Replay prüfen“)
- `backend/domain/features.py` – Z. 15: `MIN_MINUTES` statt `MIN_CANDLES` (Vortag zählt nach Minuten → klappt mit
  M5 und Stundenkerzen, Z. 74–75); `day_features(..., history_utc=None)` (Z. 85–96): Vortage optional aus anderen Kerzen
- `backend/domain/signals.py` – `evaluate_day(..., features)` / `evaluate_days(..., features)` (Z. 50, 119):
  Filter nach dem Spannen-Filter wie im Backtest (Z. 70–77) → Status „filtered“ mit Grund
- `backend/services/live.py` – `fetch_history` (Z. 49): Yahoo-Stundenkerzen 6 Monate, Cache 1 h; `session_view(...,
  features)` prüft Filter (Z. 131–136); `live_view` berechnet Merkmale aus M5 + Stundenkerzen (Z. 216–224), ohne
  Historie blockieren die Filter ehrlich („Merkmale fehlen“)
- `backend/services/replay.py` Z. 24–27, 43–46: mit Filtern immer Vorjahr laden, Merkmale wie im Backtest aus M5
- `frontend/.../strategies/types.ts` Z. 65: `humanizeFeatures` (feat_… → Kurzname); genutzt in `LiveChart.tsx` Z. 653
  (⊘-Marker) und `LivePanel.tsx` Z. 320 (Status-Text)
- Geprüft: Backtest 2016–2025 mit Filter unverändert (1.144 Trades, −0,040 R); Replay vs. Backtest an allen 260
  Tagen 2025 gleich (39 gefiltert, R gleich nach Herausrechnen der Kosten); Live mit echten Yahoo-Daten: Merkmale der
  letzten 5 Tage vorhanden, Gegenprobe (Filter blockiert alle Wochentage) → überall „filtered“

### 16:19 – Mustererkennung Schritt 3: Filter-Bausteine („ja mach schritt 3 die filter-bausteine“)
- `backend/domain/strategy.py` Z. 24–60: `FilterFeature` (14 Merkmale), `FeatureFilter` (feature, mode skip/only,
  min/max inklusive, note; Validator; `matches`/`blocks`); Z. 73: `SessionRule.filters` (Standard leer → alte
  Strategien bleiben gültig)
- `backend/domain/features.py` – Import von `run_backtest` in `day_outcomes` verschoben (Z. 120, sonst Kreis-Import),
  Ergebnisse immer ohne Filter (Z. 123), Abgleich FEATURES ↔ FilterFeature, `filter_reason` (Z. 157)
- `backend/domain/backtest.py` – `SkipReason` + „filtered“; `run_backtest(..., start=None)` (Z. 162): Merkmale
  einmal pro Sitzung (Z. 174), Filter nach dem Spannen-Filter (Z. 190), Tage vor `start` nur Vorlauf
- `backend/services/backtests.py` Z. 33–40: mit Filtern ein Jahr Vorlauf laden, dort nicht handeln
- `backend/domain/patterns.py` – Wochentag/Monat: lo = hi = Wert (für „als Filter übernehmen“)
- `backend/services/prompts.py` Z. 47: Regel 5b – `filters` nur bei ausdrücklicher Tagesbedingung, sonst leer
- `frontend/.../strategies/types.ts` Z. 22–64: `FilterFeature`, `FeatureFilter`, `FEATURE_INFO`, `describeFilter`;
  `filters` in `SessionRule`, `emptySession`, `normalizeSpec`
- `frontend/.../strategies/StrategyForm.tsx` Z. 86–94, 248 ff.: Abschnitt „Filter“ je Sitzung (hinzufügen/ändern/entfernen)
- `frontend/.../backtests/BasisCard.tsx`: Filter in „Grundlage dieses Tests“; `BacktestWorkbench.tsx`: Label „Filter“
- `frontend/.../patterns/PatternWorkbench.tsx` Z. 145 ff.: „Als Filter testen“ speichert eine Kopie der Strategie mit
  dem Fund als Filter (Original bleibt), danach Link zum Backtest; Kurznamen aus `FEATURE_INFO`
- Geprüft: Validierung lehnt Filter ohne Grenze / min > max / unbekanntes Merkmal ab; Parser-Evaluation weiter
  108/108 (`eval/parser_eval_results.json` neu geschrieben); Filter „Vortag-Trend ≤ −0,49 → nicht handeln“:
  dev −0,065 → −0,031 R, val −0,064 → −0,035 R, 2016–2025 −0,051 → −0,040 R (Summe −73,9 → −45,9 R)
- Noch NICHT: Live-Ansicht und Replay prüfen die Filter nicht (zeigen ggf. Trades, die der Backtest filtert)

### 16:12 – Mustererkennung Schritt 2: Muster-Explorer + Tab „Muster“ („ja mach schritt 2“)
- `backend/domain/patterns.py` – neu: `PeriodStat`, `PatternBucket`, `FeaturePatterns`, `PatternReport` (Z. 30–70);
  `_stat` (Gruppe vs. Rest, Welch-t, Z. 73), `_buckets` (Fünftel-Grenzen nur aus dev; Wochentag/Monat einzeln, Z. 99),
  `explore_patterns` (Z. 120): Benjamini-Hochberg q = 10 % → bestätigt/Kandidat/nicht bestätigt; zweite Stufe
  unkorrigiert p < 5 % → „Hinweis hält“/„Hinweis verschwindet“ (Z. 165 ff.); Holdout nie benutzt
- `backend/services/patterns.py` – neu: `pattern_report(spec, session)` lädt nur 2009–2022, Cache pro Sitzungsregeln
- `backend/main.py` – `GET /patterns/{strategy_id}?session=` (am Dateiende), Import `pattern_report`
- `frontend/aperture/app/patterns/page.tsx`, `app/components/patterns/types.ts`, `PatternWorkbench.tsx` – neuer Tab:
  Auswahl Strategie/Sitzung, Datensplit-Leiste (Suche/Prüfung/Holdout gesperrt), Überblick (Tests, Funde, halten),
  Fund-Karten (Gruppe vs. Rest auf dev und val), Übersicht aller Merkmale als Farbtabelle, Lesehilfe
- `frontend/aperture/app/components/NavTabs.tsx` – Tab „Muster“
- Ergebnis GBPUSD Morgen: 77 Tests, nichts übersteht die strenge Korrektur; 11 Hinweise, 2 halten auf 2020–2022
  (Vortag stark fallend, Vortag unruhig); u. a. „Dienstag gut“ verschwindet

### 15:59 – Mustererkennung Schritt 1: `domain/features.py` („ja leg los mit features.py“)
- `backend/domain/features.py` – neu:
  - Z. 17–44: `FEATURES` (14 Merkmale mit Erklärung), `OUTCOMES` (7 Ergebnisse), `PERIODS` (dev 2010–2019,
    val 2020–2022, holdout ab 2023); Z. 47 `period_of`
  - Z. 52 `_range_window` (Spanne pro Tag), Z. 62 `_previous_days` (vollständige Handelstage, Ø Tagesspanne 5/14/50)
  - Z. 77 `day_features` – Merkmale nur aus Spanne + Vortagen; `merge_asof(allow_exact_matches=False)` ordnet
    jedem Tag den letzten vollständigen Tag DAVOR zu (kein Lookahead)
  - Z. 115 `day_outcomes` – Trade-Ergebnis aus `run_backtest` + Kursbewegung 09:00–flat; Z. 147 `feature_table`
  - Z. 154 ff.: Testblock mit Lookahead-Probe (5 Tage, Daten ab 09:00 abgeschnitten → Merkmale identisch) und
    Ø R je Fünftel von 4 Merkmalen auf den dev-Daten
- Ergebnis GBPUSD: 4.155 Handelstage; stärkster Fund „Vortag stark fallend“ dev −0,20 R (t −3,84), einmal auf val
  geprüft: −0,18 R (t −1,81, n 88) – gleiche Richtung, noch nicht sicher

### 15:44 – Insights angeschlossen + Karte „Ist das Zufall?“ („mach 1 und 2“)
- `backend/services/backtests.py` Z. 12, 73: jeder neue Lauf speichert `result.insights` (`build_insights`);
  Z. 108–113: `ensure_insights` rechnet Insights für ältere Läufe aus den gespeicherten Trades nach
- `backend/main.py` Z. 10, 99–101: `GET /backtests/{id}` ruft `ensure_insights` auf
- `frontend/aperture/app/components/backtests/types.ts` Z. 53–80: `GroupStat`, `BacktestInsights`, `insights` in `BacktestDetails`
- `frontend/aperture/app/components/backtests/SignificanceCard.tsx` – neu: Gesamturteil (t-Wert aller Trades),
  auffällige Gruppen, Warnung vor Mehrfachtests (getestete Gruppen × 5 %), t-Balken je Wochentag/Richtung/
  Stop-Größe/Jahr (±2 gestrichelt, < 30 Trades blass)
- `frontend/aperture/app/components/backtests/BacktestWorkbench.tsx` Z. 9, 333: Karte unter „Wann funktioniert die Strategie?“

### 15:39 – Regel geändert: Claude darf programmieren („ändere in der claude.md wieder ab, dass du programmieren kannst“)
- `CLAUDE.md` – Abschnitt „Oberste Regel: Claude ist Tutor …“ ersetzt durch „Zusammenarbeit: Claude programmiert,
  Janne versteht und entscheidet“ (alle Stufen erlaubt; erklären mit Datei + Zeile; weiterhin keine Installationen,
  Commits, Secrets; Vermerk-Pflicht bleibt)

### 15:37 – D1: `domain/insights.py` („programmiere es einfach“ – 🧠 Kern, nur diese Datei)
- `backend/domain/insights.py` – neu: `InsightTrade` (passt auf `Trade` und gespeicherte Trade-Zeilen, `r`/`r_multiple`),
  `GroupStat` (n, Trefferquote, Ø R, Summe, t-Wert, `reliable` ab 30 Trades), `Notable`, `BacktestInsights`,
  `group_stat`, `group_by`, `stop_bucket`, `build_insights` (Gesamt, Drawdown, Verlustserie, profitable Jahre,
  Gruppen nach Jahr/Wochentag/Richtung/Ausstieg/Sitzung/Stop-Pips, auffällige Gruppen mit |t| ≥ 2, Anzahl getesteter
  Gruppen), Testblock über GBPUSD 2016–2025
- Ergebnis A1: 1.440 Trades → ~4.600 Zeichen JSON; auffällig: Freitag (t −2,42), Long (t −2,27) bei 22 getesteten Gruppen

## 20.10.2026

### 09:55 – Chart: Labels ohne Überlappung, Was-wäre-wenn-Vorschau, ziehbare Preisachse (UI 🎨, „mach beides“)
- `frontend/aperture/app/components/live/LiveChart.tsx`
  - Z. 366–391: `renderLabels` – Preis-Schilder rechts werden gesammelt (`level()` zeichnet nur noch die Linie) und
    auseinandergeschoben (min. 17 px), mit kleinem Verbindungsstrich zur echten Höhe
  - Z. 276–300: `previews` – solange Status `waiting_breakout`: Einstieg am Trigger, Stop (Mitte bzw. Gegenseite),
    Ziel (`target_r`), Stop-Pips vs. `max_stop_pips` – gleiche Regeln wie im Backend, nur zur Anzeige
  - Z. 666–698: Vorschau zeichnen (blasse grüne/rote Kästen ab Einstiegsfenster bis flat, Beschriftung „≈“;
    zu weiter Stop → „kein Trade“)
  - Z. 146–148, 317–322: Preisachse: `yView` (zoom/pan), `clipPath` für den Plotbereich
  - Z. 208–227: Mausrad über einer Preisachse = Höhe ändern
  - Z. 396–413, 415–420, 467: an der Achse ziehen = strecken/stauchen, Doppelklick = automatisch; bei manueller Höhe
    verschiebt Ziehen im Chart auch senkrecht
  - Z. 451: Knopf „↕ auto“, ⟲ setzt auch die Höhe zurück; Z. 704–705: ns-resize-Mauszeiger über den Achsen
  - Neue Prop `modules` (Regeln je Sitzung), Layer `preview`
- `frontend/aperture/app/components/live/LayerPanel.tsx` Z. 38: Checkbox „Was-wäre-wenn“
- `frontend/aperture/app/components/live/LivePanel.tsx` Z. 344: übergibt die Module der gewählten Strategie an den Chart

### 09:26 – Präsentation aktualisiert + deutsche Fassung („update die presentation.md und mach eine version auf deutsch“)
- `PRESENTATION.md` – ergänzt: Replay/Live in Lösung + Demo (Schritte 5–6), Yahoo-Grenze (ein Kurs pro Minute) bei
  den Daten, handgeprüfte Tage, pytest, neue Folie „Backtest-Annahmen“ (Strategie vs. Engine) mit R-Erklärung,
  Ausblick aktualisiert (cTrader/Orderbuch, Signal-Journal, Optimierung mit Out-of-Sample), 3 neue Fragen (R,
  beste Parameter/Overfitting, wie live ist Live)
- `PRESENTATION.de.md` – neu: dieselbe Gliederung auf Deutsch

## 19.10.2026

### 19:48 – Chart ruckelt beim Rauszoomen → Performance (UI 🎨)
Ursache: pro Zoom-Schritt ~21.600 `toLocaleString(…, { timeZone })`-Aufrufe (~0,8 s gemessen) + >10.000 SVG-Elemente.
- `frontend/aperture/app/components/live/LiveChart.tsx`
  - Z. 85–107: `aggregate` berechnet lokale Zeit (`day`, `mod` = Minute des Tages, `hhmm`) einmal pro Kerze mit EINEM
    `Intl.DateTimeFormat` (~30 ms für 7.200 Kerzen, nur bei neuen Daten)
  - Z. 180–218: Mausrad-Events werden gesammelt und per `requestAnimationFrame` max. einmal pro Bild angewendet,
    stufenloser Zoom (`Math.exp(delta)`), Handler nur einmal registriert (`viewRef`)
  - Z. 264–268: Min/Max per Schleife statt Riesen-Array
  - Z. 287, 294–297: Achse + ⊘-Marker nutzen die vorberechneten Felder
  - Z. 332: Hover nur bei Änderung neu setzen
  - Z. 483–503: Kerzen als 4 `<path>` (Dochte/Körper je Farbe) statt je `<g><line><rect>` pro Kerze

### 19:28 – Chart: echte 1m-Kerzen + in ältere Tage blättern (UI 🎨)
Ursache „nur Striche“: Yahoo liefert für Forex im 1m-Takt nur einen Kurs pro Minute (O = H = L = C bei 100 % der Kerzen).
- `frontend/aperture/app/components/live/LiveChart.tsx`
  - Z. 74–83: `isSnapshotData` (erkennt solche Daten), `fromSnapshots` (Open = Schluss der Minute davor) – nur Anzeige,
    Backend/Strategie-Auswertung unverändert
  - Z. 132: `all` = **alle** geladenen Kerzen (vorher auf den Zeitraum zugeschnitten) → Ziehen nach links zeigt ältere Tage
  - Z. 137–165: Zeitraum (Sitzung/1 Tag/3 Tage/Alle) bestimmt nur noch den Start-Ausschnitt; max. 240 bzw. 320 Kerzen
  - Z. 209–220: `visible`/`clampIdx`/`zoneVisible` → Spanne, Einstiegsfenster, Linien, Trade-Zonen auch teilweise im Bild;
    heutige Linien werden nicht mehr über alte Tage gezeichnet
  - Z. 308–333: `panBy` + Navigationsleiste über dem Chart (sichtbarer Zeitraum, ◀ älter, neuer ▶, −, +, ⟲) –
    ersetzt die Zoom-Leiste, die im Chart über der Kurs-Achse lag
  - Z. 522: „Jetzt“-Linie nur, wenn die neueste Kerze im Bild ist
  - Z. 546–551: Hinweis unter dem Chart, dass die Kerzen aus Minutenkursen abgeleitet sind
- `frontend/aperture/app/components/live/LivePanel.tsx` Z. 74: „1 Tag“ ohne 1m/3m (wären 1.440 bzw. 480 Kerzen)

### 19:23 – Chart: Zoom + Verschieben, Kerzen bleiben lesbar (UI 🎨)
Problem: Alle Kerzen des Zeitraums wurden in die feste Breite gequetscht (`step = plotW / n`) → bei 1m/3m nur noch Striche.
- `frontend/aperture/app/components/live/LiveChart.tsx`
  - Z. 65–70: Konstanten `W_TOTAL`, `PAD_LEFT`, `PLOT_W`, `DEFAULT_CANDLE_PX` (8 px), `MIN_CANDLE_PX`, `MIN_VISIBLE` (20)
  - Z. 113–148: State `view` (`count` = sichtbare Kerzen, `end` = letzte, `null` = immer die neueste) + `drag`;
    `all` = alle Kerzen des Zeitraums, `defaultView` = Start-Ausschnitt (Session: ab 30 Min vor Einstiegsfenster),
    `startIdx/endIdx` → nur `candles = all.slice(...)` wird gezeichnet
  - Z. 152–167: Mausrad-Zoom um die Mausposition (natives `wheel`-Event, `passive: false`, damit die Seite nicht scrollt)
  - Z. 212–213: X-Achse in Minuten-Schritten (5/10/15/30 Min … 1 Tag), max. ~9 Beschriftungen
  - Z. 255–276: Ziehen = verschieben (`onMove`), `zoomBy` für die Buttons
  - Z. 279–298: Zoom-Leiste oben rechts (−, +, ⟲ zurücksetzen, Hinweis „Mausrad = Zoom · Ziehen = verschieben“)
- `frontend/aperture/app/components/live/LivePanel.tsx` Z. 333–334: `key` am `<LiveChart>` → bei neuem Markt/Tag/Zeitraum/
  Kerzengröße startet der Ausschnitt neu

### Chart verständlicher: beschriftete Steuerleiste + Zeitzone (UI 🎨, Bugfix in eigenem Code)
- `frontend/aperture/app/components/live/LivePanel.tsx` – neue Hilfskomponente `Control` (Überschrift + Gruppe +
  Erklärung beim Drüberfahren); Steuerleiste neu: **Ansicht** (Live/Replay), **Tag** (nur Replay), **Markt**,
  **Zeitraum**, **Kerzengröße**, **Strategie**, „↻ Aktualisieren“ (mit Text statt nur Symbol)
- `frontend/aperture/app/components/live/LiveChart.tsx` – Achsentitel „Uhrzeit Deutschland (MESZ/MEZ) →“ unter der
  X-Achse, „Kurs“ über der Y-Achse, Zeitzonen-Kürzel im Tooltip; unterer Rand vergrößert
- `backend/services/live.py` – `drop_weekend` rechnet jetzt in deutscher Zeit: Fr ab 23:00 bis So 22:00 werden leere
  Kerzen entfernt, Samstag komplett (vorher tauchte „Sa. 17.10.“ im Chart auf)

### Strategien löschen – Frontend (UI 🎨)
- `frontend/aperture/app/components/strategies/StrategyWorkbench.tsx` – Papierkorb-Symbol in „Meine Strategien“
  (erscheint beim Drüberfahren), Bestätigung direkt in der Zeile („Wirklich löschen? Backtests werden mitgelöscht“),
  `handleDelete` ruft `DELETE /strategies/{id}` auf und entfernt die Strategie aus der Liste; Hinweis, falls der
  Endpoint im Backend fehlt (405). **Backend-Endpoint schreibt Janne selbst** (Snippet im Chat).

### A · Trade-Zonen + Signal-Marker (gemeinsam: Janne Klassen-Anfang, Rest „mach dann den rest“)
- `backend/domain/signals.py` – Janne hatte `DaySignals` mit date/session/symbol/status/reason angelegt.
  Fertiggestellt bzw. korrigiert: Name `DaySignal`, `(BaseModel)`, Typ `date` statt `datetime.date`, `import os` entfernt,
  restliche Felder (Spanne, Einstieg, Stop/Ziel, Ausstieg, r, outcome). Neu: `outcome_of` (Toleranz ±0,05 R →
  win/loss/flat), `evaluate_day` (ein Tag → DaySignal, gleiche Logik wie Backtest), `evaluate_days` (alle Handelstage,
  Feiertage mit < 100 Kerzen übersprungen, „heute“ mit aktueller Uhrzeit). Testblock: Januar 2025 = Handprüfungen.
- `backend/services/live.py` – `live_view` gibt `signals` (alle Tage der letzten ~5 Handelstage) zurück
- `backend/services/replay.py` – `replay_view` gibt `signals` für den gewählten Tag zurück
- `frontend/aperture/app/components/live/LiveChart.tsx` – Typ `DaySignal`, Prop `signals`, Ebenen `zones`/`skipped`;
  Trade-Zonen als Kasten (grün gewonnen / rot verloren / grau ±0, laufend: Ziel- und Stop-Zone getrennt) mit
  R-Label; graue ⊘-Marker mit Grund für nicht gehandelte Tage (Position sommerzeit-sicher über `entryStartIdx`)
- `frontend/aperture/app/components/live/LayerPanel.tsx` – neue Einträge „Trade-Zonen“ und „Nicht gehandelt“,
  „Trade“ heißt jetzt „Trade (heute)“
- `frontend/aperture/app/components/live/LivePanel.tsx` – reicht `signals` an den Chart weiter

## 18.10.2026

### Layer-Panel + Vortag H/L + Börseneröffnungen („mach du“)
- `backend/services/live.py` – `session_view` liefert `prev_day` (Hoch/Tief des letzten vorherigen Handelstages
  mit ≥ 100 Kerzen, damit Feiertage wie Neujahr übersprungen werden); `MARKET_OPENS` + `session_opens()`:
  Tokio 09:00, London 08:00, New York 09:30 – jeweils in der eigenen Zeitzone (Sommerzeit automatisch richtig);
  `live_view` gibt `opens` zurück
- `backend/services/replay.py` – gibt `session_view` 5 Tage vor dem gewählten Tag mit (für den Vortag), lädt in der
  ersten Januarwoche zusätzlich das Vorjahr, gibt `opens` zurück
- `frontend/aperture/app/components/live/LiveChart.tsx` – Typen `LayerKey`, `Layers`, `DEFAULT_LAYERS`, `MarketOpen`,
  `OPEN_COLORS`; Props `layers`, `opens`; jede Ebene einzeln schaltbar (Spanne, Trigger, Einstiegsfenster, flat,
  Trade, Kurs, Fadenkreuz); neu gezeichnet: Vortag H/L (cyan, gestrichelt) und Börseneröffnungen (senkrechte Linien);
  Preis-Skala berücksichtigt nur sichtbare Ebenen
- `frontend/aperture/app/components/live/LayerPanel.tsx` (neu) – Seitenleiste mit Checkboxen in Gruppen
  (Strategie / Markt / Ansicht), „alle/keine“, ↺ Standard; Auswahl wird im Browser gespeichert (localStorage)
- `frontend/aperture/app/components/live/LivePanel.tsx` – Chart + Panel nebeneinander (auf schmalen Bildschirmen
  untereinander), alte Legende entfernt (steht jetzt im Panel)

### 1m/3m-Chart + Wochenend-Fehler behoben („mach du“)
- `backend/services/live.py` – `drop_weekend` (Yahoo liefert am Wochenende leere Kerzen → raus),
  `to_m5` (1m → 5m), `fetch_intraday` holt jetzt 1-Minuten-Kerzen; `session_view` nimmt als „heute“ den letzten
  Handelstag Mo–Fr (vorher: letzter Tag mit Daten → Samstag → kaputter Chart); `live_view` wertet die Strategie
  auf M5 aus und schickt M1 an den Chart (`base_minutes: 1`)
- `backend/services/replay.py` – Strategie auf M5 (wie Backtest), Chart bekommt die 1-Minuten-Kerzen des Tages
- `frontend/aperture/app/components/live/LiveChart.tsx` – Kerzengrößen 1/3/5/15/60, Kerzenbreite max. 14 px
  (keine Riesenbalken), Mindest-Zoom bei flachen Daten
- `frontend/aperture/app/components/live/LivePanel.tsx` – Kerzengrößen 1m/3m/5m/15m/1h, je Zeitraum nur sinnvolle
  Optionen, 5m mit ● markiert (Kerzengröße der Strategie), Untertitel angepasst

### Replay: historischen Tag im Chart ansehen (#1, „mach #1“)
- `backend/services/replay.py` (neu) – `replay_view(spec, day, symbol)`: lädt das Jahr aus HistData (`load_candles`,
  gecacht), schneidet den Kalendertag in der Zeitzone der Strategie aus und wertet ihn mit `session_view` aus
  (dieselbe Logik wie Live und Backtest, „jetzt“ = Tagesende). Fehler: Wochenende/Feiertag → `LookupError`,
  Datum außerhalb 2000–2025 oder unbekannter Markt → `ValueError`. Testblock mit den von Hand geprüften Januar-Tagen.
- `backend/main.py` – Import `date`, `replay_view`; neuer Endpoint `GET /replay/{strategy_id}?day=YYYY-MM-DD&symbol=`
  (404 kein Handelstag, 400 ungültig)
- `frontend/aperture/app/components/live/LivePanel.tsx` – Modus **Live | Replay**, Datumsauswahl mit ‹ › (Wochenenden
  werden übersprungen), Zeiträume im Replay: Sitzung / Ganzer Tag, Hinweis bei Wochenende/Feiertag, `id="chart"`,
  neue Prop `initialReplayDate`
- `frontend/aperture/app/page.tsx` – liest `?replay=YYYY-MM-DD` und öffnet den Chart im Replay-Modus
- `frontend/aperture/app/components/backtests/BacktestWorkbench.tsx` – Datum in der Trade-Tabelle ist ein Link
  `/?replay=<datum>#chart`

## 17.10.2026

### Proxy fertiggestellt („mach selber“, 🔌)
- `frontend/aperture/proxy.ts` – Janne hatte Funktion `proxy` + Supabase-Client mit Request/Response-Cookies angelegt.
  Ergänzt: `getClaims()` (prüft/erneuert die Session), Weiterleitungen (nicht eingeloggt → `/login`,
  eingeloggt auf `/login` → `/`), Rückgabe von `response` (enthält erneuerte Cookies), `config.matcher`
  (statische Dateien und Bilder ausgenommen), Kommentare.
- `.claude/launch.json` (neu) – Startkonfiguration „frontend“ (`npm --prefix frontend/aperture run dev`, Port 3000),
  damit Claude das Frontend für Tests im eingebauten Browser starten kann. Getestet: ohne Login → `/login` (307), Bilder 200.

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
