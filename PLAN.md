# Umbauplan: Aperture als zusammenhängendes System

Stand: 25.10.2026

## Ziel

Aperture wird von einem Werkzeugkasten (lose Tabs) zu einem **laufenden System** umgebaut.
Eine aktive Strategie steht im Zentrum – alles andere baut darauf auf.

## Prinzipien

- **Eine aktive Strategie** pro User. Wechsel = altes System archivieren, neu anfangen.
- **Alles hängt zusammen**: Backtest, Evolution, Regime-Filter, Live-Ansicht beziehen sich auf die aktive Strategie.
- **Täglicher Betrieb**: Server schaut sich täglich die Charts an, trifft Regime-Entscheidungen, loggt alles.
- **Neustart = Aufholen**: War der Server aus, holt er verpasste Tage nach.
- **Kein LLM im historischen Backtest** (Lookahead-Bias-Regel bleibt).

---

## Phase 1 – Aktive Strategie als Kern

### 1.1 Datenmodell: `active_strategy`

Supabase-Tabelle (pro User eine Zeile):

| Spalte | Typ | Beschreibung |
|---|---|---|
| user_id | uuid (PK, FK) | Supabase Auth User |
| strategy_id | uuid (FK → strategies) | Die aktuell aktive Strategie |
| activated_at | timestamptz | Wann aktiviert |
| account_size | numeric | Simuliertes Kontoguthaben |
| state | jsonb | Laufender Zustand (Equity, Drawdown-Pause, offene Position) |

RLS: jeder sieht nur seine Zeile.

### 1.2 Datenmodell: `strategy_archive`

Wenn eine Strategie deaktiviert wird, wird der gesamte Zustand archiviert:

| Spalte | Typ |
|---|---|
| id | uuid (PK) |
| user_id | uuid |
| strategy_id | uuid |
| activated_at / deactivated_at | timestamptz |
| backtest_summary | jsonb |
| regime_log | jsonb |
| equity_curve | jsonb |

### 1.3 Backend: Endpunkte

- `POST /system/activate` – Strategie aktivieren (archiviert die alte automatisch)
- `GET /system/status` – aktive Strategie, letzter Regime-Check, Equity, nächste Sitzung
- `POST /system/reset` – aktive Strategie archivieren, kein Nachfolger
- `GET /system/archive` – Liste archivierter Läufe

### 1.4 Frontend: Neues Dashboard

Statt loser Tabs ein **zentrales Dashboard** mit der aktiven Strategie:

```
┌─────────────────────────────────────────────────────┐
│  Aperture                              [User] [⚙]  │
├─────────────────────────────────────────────────────┤
│                                                     │
│  Aktive Strategie: GBPUSD Morgen A1+A2              │
│  Seit: 22.10.2026 · Konto: 100.000 €               │
│                                                     │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐            │
│  │ Equity   │ │ Heute    │ │ Regime   │            │
│  │ +2.340 € │ │ kein     │ │ Normal   │            │
│  │ +2,3 %   │ │ Trade    │ │ A1 aktiv │            │
│  └──────────┘ └──────────┘ └──────────┘            │
│                                                     │
│  [Equity-Kurve seit Aktivierung]                    │
│                                                     │
│  Letzte Trades        Regime-Log                    │
│  ───────────          ─────────                     │
│  25.10. kein Trade    25.10. Normal, A1, risk 1.0   │
│  24.10. +1,2 R        24.10. Vorsicht, A1, risk 0.5│
│  23.10. −1,0 R        23.10. Normal, A2, risk 1.0  │
│                                                     │
│  [Backtest] [Evolution] [Strategie ändern]          │
└─────────────────────────────────────────────────────┘
```

**Ohne aktive Strategie**: Onboarding-Flow (Strategie eingeben/hochladen → LLM parst → bestätigen → aktivieren).

**Tabs bleiben**, aber kontextgebunden:
- **Dashboard** – Überblick (s. o.)
- **Backtest** – automatisch für die aktive Strategie
- **Evolution** – verbessert die aktive Strategie (neue Module/Filter finden)
- **Regime-Log** – alle LLM-Entscheidungen mit Begründung
- **Einstellungen** – Konto, Strategie wechseln/archivieren

Tabs wie Suche, Muster, Copy-Check bleiben als Werkzeuge erreichbar (z. B. unter „Werkzeuge"), aber das Dashboard ist der Einstieg.

---

## Phase 2 – Täglicher Betrieb (Scheduler)

### 2.1 `services/scheduler.py`

Ein Background-Thread, der beim Server-Start anläuft:

```
Beim Start:
  1. Letzte Regime-Entscheidung aus DB laden
  2. Fehlende Tage seit letztem Check berechnen
  3. Für jeden fehlenden Tag nachholen (ohne LLM – rein regelbasiert, oder mit Hinweis „nachgeholt")

Täglich um konfigurierbare Uhrzeit (z. B. 08:30 Europe/Berlin):
  1. Aktive Strategie laden
  2. Kursdaten der letzten Tage holen (yfinance für Live, HistData für historisch)
  3. Charts analysieren: Asien-Spanne berechnen, Vortags-Range, Volatilität
  4. LLM-Regime-Filter aufrufen (Strategie-Dokument + Chart-Daten + Kalender)
  5. Entscheidung loggen (Supabase: `regime_decisions`)
  6. Falls gestern ein Trade-Setup erkannt wurde: Ergebnis auswerten
```

### 2.2 Datenmodell: `regime_decisions`

| Spalte | Typ |
|---|---|
| id | uuid (PK) |
| user_id | uuid |
| strategy_id | uuid |
| date | date |
| session | text (z. B. "morning_gbpusd") |
| regime | text (normal / vorsicht / pause) |
| module | text (z. B. "A1") |
| bias | text (long / short / neutral) |
| risk_multiplier | numeric (0–1) |
| reasoning | text (LLM-Begründung) |
| context | jsonb (Eingabedaten: Spanne, Vola, Headlines) |
| is_backfill | boolean (nachgeholt nach Server-Ausfall?) |

### 2.3 Datenmodell: `daily_trades`

| Spalte | Typ |
|---|---|
| id | uuid (PK) |
| user_id | uuid |
| date | date |
| symbol | text |
| session | text |
| regime_id | uuid (FK) |
| entry_price / stop / target | numeric |
| result_r | numeric (null wenn noch offen) |
| status | text (setup / entered / stopped / target / flat / skipped) |

---

## Phase 3 – Evolution als Strategie-Verbesserer

Statt eigenständigem Tab: die Evolution **schlägt Verbesserungen für die aktive Strategie vor**.

- „Deine aktive Strategie nutzt A1 Ausbruch. Die Evolution hat einen Filter gefunden, der sie verbessert: ..."
- User kann den Vorschlag annehmen → Strategie wird aktualisiert (alter Zustand archiviert)
- Oder: Evolution findet ein komplett besseres Setup → „Strategie wechseln?"

---

## Phase 4 – Live-Anbindung (Paper Trading)

- cTrader Open API oder MT5 (hinter der Risk-Engine)
- Nur Demo-/Trial-Konto
- Dashboard zeigt echte offene Position + PnL
- Risk-Engine hat letztes Wort (max. Risiko, Drawdown-Pause)

---

## Umsetzungsreihenfolge

| Schritt | Was | Dateien | Aufwand |
|---|---|---|---|
| **1** | `active_strategy` + `strategy_archive` Tabellen | `supabase/schema.sql` | klein |
| **2** | Backend: activate/status/reset/archive Endpoints | `services/system.py`, `main.py` | mittel |
| **3** | Frontend: Neues Dashboard mit aktiver Strategie | `app/page.tsx`, `app/components/dashboard/` | groß |
| **4** | Onboarding-Flow (keine Strategie → anlegen) | `app/components/onboarding/` | mittel |
| **5** | Tabs kontextgebunden (Backtest/Evolution für aktive) | diverse | mittel |
| **6** | `regime_decisions` Tabelle + Regime-Endpoint | `supabase/schema.sql`, `services/regime.py` | mittel |
| **7** | Scheduler (täglicher Check + Nachholen) | `services/scheduler.py` | mittel |
| **8** | Regime-Log Tab im Frontend | `app/components/regime/` | mittel |
| **9** | Evolution als Verbesserer verdrahten | `services/evolve.py` anpassen | mittel |
| **10** | Live-Anbindung (Paper Trading) | `services/broker.py` | groß |

**Empfehlung: Schritte 1–5 zuerst** – danach sieht Aperture wie ein System aus.
Schritte 6–8 bringen den täglichen Betrieb. Schritte 9–10 sind Phase 2+.

---

## Ideenliste (später)

- **trader.dev MCP-Server** (`https://mcp.trader.dev/mcp`): Pine Script Backtests aus Claude, Parameter-Sweeps,
  Live-Signale + Telegram-Alerts. Mögliche Verwendung: Backtest-Validierung (Ergebnis gegen TradingView abgleichen),
  Alert-Pipeline für Regime-Entscheidungen, zusätzliche Datenquelle. Nicht Kern, sondern Ergänzung.

---

## Was bleibt, was geht

| Bestehendes Feature | Bleibt | Änderung |
|---|---|---|
| Auth (Google/Supabase) | ✅ | – |
| LLM-Parser (Dokument → Spec) | ✅ | wird Teil des Onboardings |
| Backtest-Engine | ✅ | läuft automatisch für aktive Strategie |
| Risk-Engine + FTMO-Check | ✅ | – |
| Evolution / GA | ✅ | wird Verbesserer statt eigenständig |
| Strategie-Suche | ✅ | bleibt als Werkzeug |
| Muster-Explorer | ✅ | bleibt als Werkzeug |
| Copy-Check | ✅ | bleibt als Werkzeug |
| Live-Chart (yfinance) | ✅ | wird Teil des Dashboards |
| Lose Tab-Struktur | ❌ | Dashboard + kontextgebundene Tabs |
