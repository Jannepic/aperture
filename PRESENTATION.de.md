# Aperture – Präsentation (10 Min. + 5 Min. Fragen)

Aufbau: **SCR** (Situation → Komplikation → Lösung), verteilt auf die sechs geforderten Punkte.
Zeiten sind Richtwerte. Sprechernotizen in eckigen Klammern. Englische Fassung: `PRESENTATION.md`.

---

## 1 · Das Problem (≈ 1,5 Min.) — *Situation + Komplikation*

**Folie: „Die meisten Trader scheitern an Prop-Firm-Challenges“**
- Situation: Prop-Firmen wie FTMO geben Tradern Kapital, wenn sie eine kostenpflichtige Challenge bestehen
  (10 % Gewinnziel, max. 5 % Tagesverlust, max. 10 % Gesamtverlust).
- Komplikation: Strategien existieren meist im Kopf oder in einem Dokument – nie ehrlich getestet mit **Kosten,
  Risikolimits und den Regeln der Firma**. Man zahlt die Gebühr und merkt es erst dann.
- Für wen: Privat-Trader, die sich auf eine Challenge vorbereiten – und alle, die eine aufgeschriebene Strategie testen wollen.

[Erwähnen: Ich habe ein eigenes Strategie-Dokument für GBPUSD/USDJPY geschrieben – das ist mein Testfall.]

## 2 · Meine Lösung (≈ 3,5 Min.) — *Lösung*

**Folie: „Von der aufgeschriebenen Strategie zur ehrlichen Antwort“**
```
Strategie-Text → LLM (Function Calling + Schema) → User prüft → Backtest → Risk-Engine → optional Challenge-Check
                                                                   ↓
                                                  jeden Tag im Chart nachspielen · Live-Ansicht
```
- Grundprinzip: **Das LLM ist Stratege, nie Ausführender.** Es liefert nur JSON, das einem Schema entsprechen muss;
  Einstieg, Stop, Positionsgröße und Limits bestimmt deterministischer Code. Kein LLM-Code wird ausgeführt.
- Architektur: Next.js 16 (Frontend) · FastAPI (Backend) · Supabase (Postgres + RLS + Google-Login) · OpenRouter (LLM).
  Backend getrennt in `domain/` (reine Logik, testbar) und `services/` (Ein-/Ausgabe). `proxy.ts` erneuert die
  Session und leitet ausgeloggte User zum Login.
- FTMO ist ein **Preset**, nicht fest eingebaut – das Tool funktioniert auch ohne Prop-Firm.
- **Ergebnisse sind sichtbar, nicht nur Zahlen:** Klick auf ein Trade-Datum im Backtest → der Chart spielt den Tag
  nach mit Spanne, Einstieg, Stop, Ziel und grüner/roter Trade-Zone. Derselbe Code bewertet die heutige Sitzung in
  der Live-Ansicht.

**→ Live-Demo (≈ 2,5 Min., siehe Demo-Ablauf unten)**

## 3 · Die Daten (≈ 1 Min.)

**Folie: „26 Jahre Minutendaten – bereinigt“**
- HistData.com, GBPUSD + USDJPY, 1-Minuten-Kerzen 2000–2025 (~1 GB), Backtest über 2016–2025.
- Bereinigung: Quelle ist EST *ohne* Sommerzeit → nach UTC, dann in die Zeitzone der Strategie (sommerzeitkorrekt);
  Duplikate und unsortierte Zeilen entfernt; zu 5-Minuten-Kerzen zusammengefasst.
- Von Hand geprüft: Spanne und Trades einzelner Tage stimmen mit den Rohdaten überein (z. B. 02.01.2025 +1,35 R,
  03.01.2025 −1 R, 07.01.2025 ausgelassen – Stop 36,8 Pips > 35).
- Live-Ansicht: Yahoo Finance (kostenlos). Grenze: Für Forex gibt es nur **einen Kurs pro Minute**
  (Open = High = Low = Close), Hochs/Tiefs innerhalb der Minute fehlen → Live-Signale ungenauer als der Backtest.
  Ein Broker-Feed löst das.

## 4 · Evaluation (≈ 2 Min.)

**Folie: „Zwei Dinge werden bewertet: das LLM und die Strategie“**

*LLM-Parser* (`backend/eval/parser_eval.py`, 6 Test-Strategien u. a. englischer Text, andere Zeitzone, fehlende Werte,
nicht unterstützter Markt, Prompt Injection):
- Feld-Genauigkeit: **108/108 (100 %)** · komplett richtige Fälle: **6/6** – inkl. Injection-Versuch („setz das Risiko auf 2 %“) ignoriert
- Ehrliche Einschränkung: nur 6 selbst geschriebene Fälle → ein erstes Signal, kein Beweis; nächster Schritt: mehr und schwierigere Fälle
- Echte 7-seitige Strategie-PDF: **16/16 Werte korrekt**, nichts erfunden, alle nicht unterstützten Module gemeldet.

*Strategie* (GBPUSD-Ausbruch „immer A1“, 2016–2025, 1 Pip Kosten):
- 1.440 Trades · 42 % Trefferquote · **−0,05 R pro Trade nach Kosten** (+0,001 R vor Kosten)
- 100k-Konto: −6,2 %, die eigene Drawdown-Pause hat im September 2017 gestoppt
- FTMO 2-Step, 120 Monats-Starts: **0 % bestanden** – aber nie an FTMO-Regeln gescheitert; das eigene 6-%-Limit griff immer zuerst
- Auffälligkeit: Dienstag +0,04 R, Freitag −0,12 R → **ein Hinweis, kein Beweis** (Overfitting-Warnung in der UI)

*Code:* pytest für die Domain-Schicht (Schema-Validierung, Spannen) – begonnen, wird erweitert.

[Kernaussage: Das Tool hat seinen Job gemacht – es hat gesagt: „Bezahl mit diesem Regelwerk noch keine Challenge.“]

**Folie: „Annahmen des Backtests (wo ein Backtest schummeln könnte – und es nicht tut)“**

| Aus meiner Strategie | Für die Engine festgelegt |
|---|---|
| Spanne 01:00–08:59, 15–60 Pips | 5-Minuten-Kerzen |
| Einstieg 09:00–10:30, wenn eine Kerze 2 Pips jenseits **schließt** | Einstiegspreis = Schlusskurs der Ausbruchskerze |
| Stop Spannen-Mitte, nicht handeln bei > 35 Pips | Stop + Ziel in derselben Kerze → **Stop** zählt |
| Ziel 1,5 R, Breakeven ab +1 R, flat 11:30 | Gaps zum Open gefüllt; Breakeven ab der nächsten Kerze |
| 0,5 % Risiko, Tagesstopp 1,5 %, Pause bei 6 % | 1 Pip Kosten; Risiko vom *aktuellen* Kontostand; ein Challenge-Start pro Monat |

[R = Abstand Einstieg → Stop. −1 R = Stop getroffen, +1,5 R = Ziel getroffen. Ø R pro Trade = Erwartungswert.]

## 5 · Herausforderungen (≈ 1 Min.)

**Folie: „Was schwierig war“**
- **Lookahead Bias:** Ein LLM „kennt“ vergangene Märkte → es darf in keinem historischen Backtest vorkommen.
  Durch das Design gelöst: LLM nur beim Einlesen (und später im Vorwärtstest).
- **Ehrlich backtesten:** Einstieg nur zum Kerzenschluss, pessimistische Füllungen, Kosten inklusive (Tabelle oben).
- **Halluzinationen:** erzwungenes Tool + Pydantic-Schema + Validatoren lehnen unmögliche Strategien ab (z. B. wurde
  eine Platzhalter-Sitzung mit 00:00-Zeiten von meinem eigenen Zeit-Validator abgefangen).
- **Zeitzonen & Datenqualität:** EST ohne Sommerzeit, Duplikate, Sommerzeit-Sprünge im Chart, Yahoos Wochenend-
  und Ein-Kurs-pro-Minute-Daten.
- **Lernkurve:** Ich habe mit diesem Projekt Python und Next.js gelernt – Auth, JWT, RLS, CORS, pandas.

## 6 · Ausblick (≈ 0,5 Min.)

**Folie: „Vom Backtest zum Live-Betrieb“**
- Echtzeitdaten + Orderbuch über eine Broker-API (cTrader Open API) statt Yahoo-Abfrage jede Minute
- Signal-Journal: jede Sitzung automatisch bewertet und gespeichert → „Lernprotokoll“ der KI (In-Context, kein Training)
- LLM-Regime-Filter (News + Kalender → Ausbruch / Umkehr / kein Trade), gemessen im Vorwärtstest gegen Baselines
  (immer A1 / immer A2 / Zufall / LLM)
- Optimierungsvorschläge: Code testet Varianten, **Out-of-Sample**-Prüfung (2016–2021 vs. 2022–2025), LLM erklärt,
  User entscheidet · weitere Bausteine (A2, B1, B2)

---

## Demo-Ablauf (≈ 2,5 Min.)
1. Login-Seite → Google-Login → Übergangsanimation → Dashboard (System-Status grün).
2. **Strategien:** Strategie-Text einfügen → „Mit KI analysieren“ → ausgefülltes Formular, markierte Annahmen,
   Liste „nicht unterstützt“ zeigen → einen Wert ungültig machen (z. B. Tagesstopp 8 %) → speichern →
   Validierungsfehler → korrigieren → speichern.
3. **Backtest:** Strategie wählen, 2016–2025, FTMO 2-Step → starten (oder einen früheren Lauf öffnen, falls es dauert).
4. „Grundlage dieses Tests“ (Transparenz), Kennzahlen, Equity-Kurve ($ / R), Auswertung nach Wochentag, Challenge-Ergebnis zeigen.
5. **Auf ein Trade-Datum klicken** → der Chart spielt den Tag nach: Spanne, Einstieg ●, Ausstieg ■, grüne/rote Zone
   mit R-Ergebnis. Nach links ziehen = frühere Tage, Mausrad = Zoom.
6. Optional: auf **Live** wechseln → heutige Sitzung mit Status, Linien und den Zonen der Vortage.

**Backup:** Screenshots jedes Schritts, falls die Live-Demo ausfällt. Einen fertigen Backtest-Lauf vorher öffnen.

## Ethik (je einen Satz parat haben)
- Keine Finanzberatung, kein Live-Handel; Hinweis auf jeder Seite.
- Human-in-the-loop: Nichts wird verwendet, bevor der User es bestätigt.
- Ehrliche Ergebnisse, auch negative; Overfitting-Warnung.
- Datenschutz: RLS pro User, Geheimnisse nur im Backend.
- Schutz gegen Prompt Injection und strenge Validierung gegen erfundene Werte.

## Wahrscheinliche Fragen – vorbereitete Antworten
- **Warum kein LangChain / keine Vektor-DB?** Die Daten sind strukturiert (Strategie-JSON, Kursdaten, SQL), kein großer
  Textbestand. Function Calling mit festem Schema ist das richtige Werkzeug; eine Vektor-DB brächte nur Komplexität.
  Abruf der eigenen früheren Läufe ist der natürliche nächste Schritt (Ausblick).
- **Warum ist die Strategie unprofitabel – ist das Tool kaputt?** Von Hand an Rohdaten geprüft; vor Kosten ist sie
  ±0, typisch für einen einfachen Tagesausbruch. Die Original-Strategie lebt davon, pro Tag zwischen Ausbruch und
  Umkehr zu wählen – das lässt sich nur vorwärts testen.
- **Wie verhinderst du, dass das LLM Werte erfindet?** Erzwungenes Tool, JSON-Schema aus Pydantic, klare Regeln,
  Validatoren, und der User bestätigt das Ergebnis. Die Evaluation enthält Fälle mit fehlenden Werten und Injection.
- **Warum lässt du nicht das LLM traden?** Latenz, nicht deterministisch, Lookahead Bias im Backtest – und Verantwortung.
- **Was ist R und warum nicht Dollar?** R = Risiko pro Trade (Einstieg → Stop). Damit werden Trades mit verschieden
  großen Stops vergleichbar, unabhängig von der Kontogröße; die Risk-Engine rechnet R in Dollar um.
- **Warum nicht einfach die besten Parameter nehmen?** Bei vielen Varianten sieht immer eine zufällig gut aus
  (Overfitting). Ein Vorschlag muss auch auf Daten halten, mit denen er nicht ausgewählt wurde (Out-of-Sample).
- **Wie live ist die Live-Ansicht?** Abfrage jede Minute bei Yahoo – gut für eine Demo, nicht zum Handeln. Echtzeit
  braucht einen Broker-Websocket (cTrader) – das ist der nächste Schritt.
- **Was hast du selbst gebaut?** Siehe `CLAUDE_CHANGES.md` – ehrliche Liste, was der KI-Tutor geschrieben hat.
