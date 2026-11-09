# Trendflow-Strategie GBPJPY

## Markt
GBPJPY (GBP/JPY), Forex. Zeitzone Europe/Berlin.

## Übersicht
Trendfolge-Strategie basierend auf Smart-Money-Konzepten. Der Trend wird aus der
Asien-Session abgeleitet (Bias), der Einstieg erfolgt in der London-Session an
institutionellen Zonen (Order Blocks, Fair Value Gaps) in Trendrichtung.
Nur 1 Trade pro Tag, nur in der London-Killzone.

## Session: London-Morgen

### Referenz-Spanne (Asia-Range)
- Zeitraum: 01:00 – 08:59 (Europe/Berlin)
- Zweck: Bestimmt den Tages-Bias und die Referenz-Zone
- Mindestbreite: 20 Pips (sonst kein klarer Bias → kein Trade)
- Maximalbreite: 100 Pips (zu viel Bewegung → erhöhtes Risiko → kein Trade)

### Bias-Bestimmung
- Asia Close > Asia Open → **Long-Bias** (Käufer dominieren)
- Asia Close < Asia Open → **Short-Bias** (Verkäufer dominieren)
- Spanne < 20 Pips → kein Bias → kein Trade

### Einstiegsfenster
- Zeitraum: 09:00 – 11:00 (London-Killzone)
- Flat-Zeit: 11:30 (alle offenen Positionen schließen)

### Einstiegsregeln
1. **Long-Bias:**
   - Preis zieht zurück an einen frischen bullischen Order Block ODER eine bullische FVG
   - Order Block = letzte bearische Kerze vor einem starken Aufwärts-Impuls
   - FVG = Lücke im 3-Kerzen-Muster (Kerze 3 Low > Kerze 1 High)
   - Einstieg: Kerzenschluss innerhalb der Zone in Long-Richtung (Close > Open)

2. **Short-Bias:**
   - Preis läuft hoch an einen frischen bearischen Order Block ODER eine bearische FVG
   - Order Block = letzte bullische Kerze vor einem starken Abwärts-Impuls
   - FVG = Lücke nach unten (Kerze 3 High < Kerze 1 Low)
   - Einstieg: Kerzenschluss innerhalb der Zone in Short-Richtung (Close < Open)

3. **Bonus-Konfluenz (optional, bevorzugt):**
   - Die Zone liegt auf einem Key Level (Vortag Hoch/Tief oder Vorwoche Hoch/Tief)
   - Mehrere Zonen überlappen sich

### Stop-Loss
- Gegenüberliegendes Ende des Order Blocks + 2 Pips Buffer
- Bei FVG: gegenüberliegende Kante der FVG + 2 Pips Buffer
- Maximaler Stop: 50 Pips (darüber → kein Trade)

### Take-Profit
- Ziel: 1.5 R (1.5 × Risiko)
- Alternativ: nächstes Key Level in Handelsrichtung (wenn näher als 1.5R)
- Breakeven: Stop auf Einstiegspreis verschieben ab 1.0 R Gewinn

### Risiko-Management
- Risiko pro Trade: 0,5 % vom Konto
- Maximaler Tagesverlust: 1,5 %
- Drawdown-Pause: Trading stoppen bei 6 % Drawdown vom Höchststand
- Maximal 1 Trade pro Tag und Markt
- Position muss bis 11:30 geschlossen sein (Flat-Regel)

## Key Levels (als Referenz, nicht als eigene Einstiegsregel)
- Vortag Hoch / Vortag Tief
- Vorwoche Hoch / Vorwoche Tief
- Dienen als Konfluenz-Zonen und Take-Profit-Ziele

## Nicht enthalten (Phase 2)
- Abendsession (18:00–22:00)
- Break of Structure / Change of Character als zusätzlicher Filter
- Multi-Timeframe-Analyse (höherer Zeitrahmen für übergeordneten Trend)
- Nachrichtenereignisse als Filter (NFP, BOE, BOJ)
