"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

/* ── Markt-Konfigurationen ─────────────────────────────────── */

interface MarketConfig {
  key: string;
  label: string;
  symbol: string;
  pipMultiplier: number;
  pipSize: number;
  pipTip: string;
  maxStopPips: number;
  rangeMin: number;
  rangeMax: number;
  asiaStart: string;
  asiaEnd: string;
  color: string;
  description: string;
}

const MARKETS: MarketConfig[] = [
  {
    key: "gbpjpy",
    label: "GBPJPY",
    symbol: "GBPJPY",
    pipMultiplier: 100,
    pipSize: 0.01,
    pipTip: "Bei GBPJPY sind Pips die letzten 2 Stellen vor dem Komma. Hoch 212.500 − Tief 212.300 = 20 Pips.",
    maxStopPips: 50,
    rangeMin: 20,
    rangeMax: 100,
    asiaStart: "01:00",
    asiaEnd: "08:59",
    color: "fuchsia",
    description: "Forex-Paar, enge Ranges, Asia-Ausbruch",
  },
  {
    key: "xauusd",
    label: "XAUUSD (Gold)",
    symbol: "XAUUSD",
    pipMultiplier: 10,
    pipSize: 0.1,
    pipTip: "Bei Gold (XAUUSD) ist 1 Pip = 0.10 USD. Also 2650.00 → 2651.00 = 10 Pips, 2650.00 → 2650.50 = 5 Pips.",
    maxStopPips: 80,
    rangeMin: 30,
    rangeMax: 2000,
    asiaStart: "01:00",
    asiaEnd: "08:59",
    color: "amber",
    description: "Gold, größere Moves, höhere Volatilität",
  },
];

/* ── Live-Quote Typ ──────────────────────────────────────── */

interface Quote {
  symbol: string;
  price: number;
  pip: number;
  pip_value_usd: number;
  pip_value_eur: number;
  spread_pips: number;
  digits: number;
}

/* ── Zeitabhängige Guidance ───────────────────────────────── */

interface TimeGuidance {
  phase: string;
  phaseColor: string;
  biasSource: string;
  biasHow: string[];
  chartFocus: string[];
  zoneTips: string[];
  warning: string | null;
}

function getTimeGuidance(hour: number): TimeGuidance {
  if (hour >= 1 && hour < 9) {
    return {
      phase: "Asia-Session (01:00–09:00)",
      phaseColor: "text-violet-300",
      biasSource: "Asia läuft noch – Bias ist noch nicht entschieden",
      biasHow: [
        "Die Asia-Session läuft noch. Warte bis mindestens 09:00 für einen klaren Bias.",
        "Du kannst aber schon den Chart vorbereiten und Zonen markieren.",
      ],
      chartFocus: [
        "Achte auf Zonen (Order Blocks, FVGs) die sich gerade bilden.",
        "Vortag Hoch/Tief (gelbe Linien) als potenzielle Reaktionspunkte markieren.",
        "Noch kein Trade – nur vorbereiten.",
      ],
      zoneTips: [
        "Zonen die sich jetzt bilden, könnten später relevant werden.",
        "Notiere dir auffällige Level für die London-Session.",
      ],
      warning: "Asia läuft noch – Bias steht erst ab 09:00 fest.",
    };
  }

  if (hour >= 9 && hour < 13) {
    return {
      phase: "London-Session (09:00–13:00)",
      phaseColor: "text-blue-300",
      biasSource: "Asia-Bias (Close vs. Open der Asia-Kerzen)",
      biasHow: [
        "Schau auf die Asia-Session (01:00–09:00): Close höher als Open → Long, tiefer → Short.",
        "Der Asia-Bias ist in der London-Session am zuverlässigsten.",
        "Screenshot: Zoom so raus, dass die komplette Asia-Session sichtbar ist.",
      ],
      chartFocus: [
        "Wo hat der Preis in Asia reagiert? Gibt es ungetestete Zonen?",
        "Nach einem starken Asia-Move: erwarte einen Pullback bevor du einsteigst.",
        "Vortag Hoch/Tief sind besonders relevant – oft der erste große Reaktionspunkt.",
      ],
      zoneTips: [
        "Long-Bias → blaue Box UNTER dem Preis, idealerweise im Bereich des Asia-Pullbacks.",
        "Short-Bias → rote Box ÜBER dem Preis.",
        "Stärkste Zonen: Order Block + Vortag Hoch/Tief auf dem gleichen Level.",
      ],
      warning: null,
    };
  }

  if (hour >= 13 && hour < 15) {
    return {
      phase: "Mittagspause (13:00–15:00)",
      phaseColor: "text-amber-300",
      biasSource: "London-Move als Referenz",
      biasHow: [
        "Die London-Session ist vorbei. Der Asia-Bias wird schwächer.",
        "Schau dir an, was London gemacht hat: Hat der Preis den Asia-Bias bestätigt oder gedreht?",
        "Screenshot: Zoom so, dass Asia + London sichtbar sind.",
      ],
      chartFocus: [
        "Oft ruhige Phase – viele Trader sind in der Pause.",
        "Wenn London den Asia-Bias bestätigt hat → Trend ist stark, US könnte fortsetzen.",
        "Wenn London gedreht hat → Vorsicht, Markt ist unsicher.",
      ],
      zoneTips: [
        "Frische Zonen aus der London-Session sind jetzt relevant.",
        "Asia-Zonen die schon getestet wurden → ignorieren.",
        "Warte lieber auf 15:00 (US-Open) für klarere Setups.",
      ],
      warning: "Mittagspause – Markt oft ruhig, weniger gute Setups.",
    };
  }

  if (hour >= 15 && hour < 20) {
    return {
      phase: "US-Session (15:00–20:00)",
      phaseColor: "text-orange-300",
      biasSource: "London-Move (nicht mehr Asia-Bias!)",
      biasHow: [
        "WICHTIG: Der Asia-Bias gilt hier kaum noch. Viele Trader nehmen Gewinne mit.",
        "Referenz ist jetzt der London-Move: Wohin hat London den Preis gebracht?",
        "London war Long → US kann fortsetzen ODER Profit-Taking → Pullback/Reversal.",
        "Screenshot: Zoom so, dass der ganze Tag sichtbar ist (Asia + London + aktuell).",
      ],
      chartFocus: [
        "14:30 US-Wirtschaftsdaten → können den Markt komplett drehen!",
        "Achte auf das Volumen – steigt es? Dann kommt Bewegung.",
        "Wenn der Preis Zonen aus London nochmal testet → potentieller Einstieg.",
      ],
      zoneTips: [
        "Frische Zonen aus der US-Session bevorzugen.",
        "London-Zonen die NICHT getestet wurden → immer noch gültig.",
        "Asia-Zonen → zu alt, ignorieren.",
      ],
      warning: "Asia-Bias ist nachmittags weniger zuverlässig – London-Move als Referenz nutzen!",
    };
  }

  // 20:00+ oder 00:00
  return {
    phase: "Spät-Session (ab 20:00)",
    phaseColor: "text-red-300",
    biasSource: "Tages-Trend (Gesamtbild)",
    biasHow: [
      "Markt wird ruhiger. Weniger Volumen = weniger zuverlässige Setups.",
      "Wenn du jetzt tradest: Schau auf den gesamten Tagesverlauf als Referenz.",
    ],
    chartFocus: [
      "Spread wird größer – Kosten steigen.",
      "Weniger Marktteilnehmer → Fakeouts wahrscheinlicher.",
      "Nur traden wenn ein sehr klares Setup da ist.",
    ],
    zoneTips: [
      "Nur frische, ungetestete Zonen aus der US-Session.",
      "Ältere Zonen sind zu diesem Zeitpunkt verbraucht.",
    ],
    warning: "Späte Stunde – größere Spreads, weniger Volumen. Nur traden bei klarem Setup.",
  };
}

/* ── Steps pro Markt generieren ────────────────────────── */

interface Step {
  title: string;
  instructions: string[];
  inputs?: { key: string; label: string; type: "number" | "select" | "text"; options?: string[]; step?: string }[];
  decision?: { yes: string; no: string; noAction: "stop" | "next" };
  hasCalc?: boolean;
}

function buildSteps(m: MarketConfig, guidance: TimeGuidance): Step[] {
  return [
    {
      title: "Chart öffnen",
      instructions: [
        `Öffne ${m.symbol} im 5-Minuten-Chart auf TradingView.`,
        "Zoom raus, bis du die ganze Nacht siehst (ab 01:00).",
        "Der Trendflow-Indikator sollte aktiv sein (farbige Boxen + Hintergründe sichtbar).",
        "",
        `📍 Aktuelle Phase: ${guidance.phase}`,
        ...guidance.chartFocus.map((tip) => `→ ${tip}`),
      ],
    },
    {
      title: "Asia-Range ablesen",
      instructions: [
        `Schau auf die Kerzen zwischen ${m.asiaStart} und ${m.asiaEnd} (die Asia-Killzone).`,
        "Halte das Fadenkreuz auf den höchsten Punkt → lies den Preis rechts ab.",
        "Halte das Fadenkreuz auf den tiefsten Punkt → lies den Preis rechts ab.",
        `Tipp: ${m.pipTip}`,
      ],
      inputs: [
        { key: "asia_high", label: "Asia-Hoch", type: "number", step: "0.01" },
        { key: "asia_low", label: "Asia-Tief", type: "number", step: "0.01" },
      ],
      decision: {
        yes: `Range ist ${m.rangeMin}–${m.rangeMax} Pips → weiter`,
        no: `Range < ${m.rangeMin} oder > ${m.rangeMax} Pips → KEIN TRADE`,
        noAction: "stop",
      },
    },
    {
      title: "Bias bestimmen",
      instructions: [
        `Referenz: ${guidance.biasSource}`,
        "",
        ...guidance.biasHow,
        "",
        "Generell: Close HÖHER als Open → LONG · Close TIEFER als Open → SHORT",
      ],
      inputs: [
        {
          key: "bias",
          label: "Dein Bias heute",
          type: "select",
          options: ["Long", "Short"],
        },
      ],
    },
    {
      title: "Zone suchen",
      instructions: [
        ...guidance.zoneTips,
        "",
        "Allgemein:",
        "Long-Bias → suche eine BLAUE Box UNTER dem aktuellen Preis.",
        "Short-Bias → suche eine ROTE Box ÜBER dem aktuellen Preis.",
        "Die Box sollte noch nicht vom Preis durchbrochen worden sein.",
        "Bonus: Liegt die Box auf der gelben Linie (Vortag Hoch/Tief)? → stärkere Zone.",
      ],
      decision: {
        yes: "Passende Box gefunden → weiter",
        no: "Keine passende Box → KEIN TRADE",
        noAction: "stop",
      },
    },
    {
      title: "Einstieg + Stop eingeben",
      instructions: [
        "Warte auf eine Bestätigungskerze IN der Box, dann gib deine Order in MetaTrader auf.",
        "Mach einen Screenshot der Order (mit Entry und Stop sichtbar).",
        "Füge ihn hier ein (⌘V) – das LLM liest Entry, Stop und Richtung automatisch aus.",
        "Oder trag die Werte manuell ein – der Rechner berechnet Lots und TP.",
      ],
      inputs: [
        { key: "entry_price", label: "Entry-Preis", type: "number", step: "0.01" },
        { key: "stop_price", label: "Stop-Preis", type: "number", step: "0.01" },
      ],
      hasCalc: true,
      decision: {
        yes: "Werte stimmen → Order aufgeben",
        no: "Kein gutes Setup → KEIN TRADE",
        noAction: "stop",
      },
    },
    {
      title: "Order aufgeben",
      instructions: [
        "Geh in MetaTrader → Neue Order.",
        `Symbol: ${m.symbol}`,
        "Typ: Sell (Short) oder Buy (Long) – je nach Bias",
        "Übernimm die berechneten Werte (Lots, SL, TP) aus dem Rechner oben.",
        "→ Order absenden.",
      ],
    },
    {
      title: "Warten + Schließen",
      instructions: [
        "Entweder TP wird getroffen → Gewinn (+1.5R)",
        "Oder SL wird getroffen → Verlust (−1.0R)",
        "Oder Killzone vorbei und der Trade läuft noch → ALLES SCHLIESSEN.",
        "Ab 1.0R Gewinn: Stop auf Entry verschieben (Breakeven).",
        "",
        "Danach: Screenshot vom MetaTrader → in Aperture Journal einfügen (⌘V).",
      ],
    },
  ];
}

/* ── Rechner-Komponente ──────────────────────────────────── */

function CalcPanel({
  market,
  quote,
  values,
}: {
  market: MarketConfig;
  quote: Quote | null;
  values: Record<string, string>;
}) {
  const entry = parseFloat(values.entry_price);
  const stop = parseFloat(values.stop_price);
  const isLong = values.bias === "Long";
  const pipValueEur = quote?.pip_value_eur ?? 6.5;
  const riskEur = 50;

  if (!entry || !stop || !values.bias) return null;

  const stopDistPrice = Math.abs(entry - stop);
  const stopPips = Math.round(stopDistPrice / market.pipSize);
  const lots = Math.floor((riskEur / (stopPips * pipValueEur)) * 100) / 100;
  const tpDistPrice = stopDistPrice * 1.5;
  const tp = isLong ? entry + tpDistPrice : entry - tpDistPrice;
  const digits = quote?.digits ?? (market.symbol === "GBPJPY" ? 3 : 2);
  const riskActual = Math.round(stopPips * pipValueEur * lots * 100) / 100;

  const stopOk = stopPips <= market.maxStopPips;
  const directionOk = isLong ? stop < entry : stop > entry;

  return (
    <div className="rounded-xl bg-white/5 p-4 ring-1 ring-white/10 space-y-3">
      <p className="text-xs font-medium text-white/50 uppercase tracking-wider">
        Auto-Rechner ({market.symbol})
      </p>

      {!directionOk && (
        <div className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300 ring-1 ring-red-500/30">
          Stop liegt auf der falschen Seite! {isLong ? "Long → Stop muss UNTER Entry" : "Short → Stop muss ÜBER Entry"}.
        </div>
      )}

      {directionOk && !stopOk && (
        <div className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300 ring-1 ring-red-500/30">
          Stop zu groß: {stopPips} Pips (max. {market.maxStopPips}). KEIN TRADE.
        </div>
      )}

      {directionOk && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <CalcValue label="Stop" value={`${stopPips} Pips`} ok={stopOk} />
          <CalcValue label="Lots" value={lots.toFixed(2)} ok={lots > 0} highlight />
          <CalcValue label="Take Profit" value={tp.toFixed(digits)} ok />
          <CalcValue label="Risiko" value={`${riskActual.toFixed(0)}€`} ok={riskActual <= 55} />
        </div>
      )}

      {directionOk && stopOk && (
        <div className="mt-2 grid grid-cols-2 gap-3 text-xs text-white/40 sm:grid-cols-4">
          <p>Pip-Wert/Lot: {pipValueEur.toFixed(2)}€</p>
          <p>Reward: {(tpDistPrice / market.pipSize).toFixed(0)} Pips</p>
          <p>R:R = 1 : 1.5</p>
          {quote && <p>Kurs: {quote.price} (live)</p>}
        </div>
      )}

      {directionOk && stopOk && (
        <div className="mt-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200 ring-1 ring-emerald-500/30">
          <strong>MetaTrader:</strong> {isLong ? "Buy" : "Sell"} {lots.toFixed(2)} Lots · SL {stop.toFixed(digits)} · TP {tp.toFixed(digits)}
        </div>
      )}

      {directionOk && stopOk && values.user_lots && (
        <div className="mt-2 rounded-lg bg-blue-500/10 px-3 py-2 text-sm text-blue-200 ring-1 ring-blue-500/30 space-y-1">
          <p className="font-medium">Deine Order vs. Empfehlung:</p>
          {parseFloat(values.user_lots) !== lots && (
            <p>Lots: {values.user_lots} → empfohlen: <strong>{lots.toFixed(2)}</strong>
              {parseFloat(values.user_lots) > lots && " (du riskierst mehr als 0.5%)"}
            </p>
          )}
          {values.user_tp && Math.abs(parseFloat(values.user_tp) - tp) > market.pipSize * 2 && (
            <p>TP: {values.user_tp} → empfohlen: <strong>{tp.toFixed(digits)}</strong> (1.5R)</p>
          )}
          {!values.user_tp && <p>Kein TP gesetzt → empfohlen: <strong>{tp.toFixed(digits)}</strong></p>}
          {parseFloat(values.user_lots) === lots && values.user_tp && Math.abs(parseFloat(values.user_tp) - tp) <= market.pipSize * 2 && (
            <p className="text-emerald-300">Alles passt!</p>
          )}
        </div>
      )}
    </div>
  );
}

function CalcValue({ label, value, ok, highlight }: { label: string; value: string; ok: boolean; highlight?: boolean }) {
  return (
    <div>
      <p className="text-xs text-white/40">{label}</p>
      <p
        className={`mt-0.5 text-lg font-semibold ${
          !ok ? "text-red-400" : highlight ? "text-emerald-300" : "text-white"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

/* ── Screenshot-Paste-Komponente ──────────────────────────── */

function ScreenshotPaste({
  values,
  setValues,
}: {
  values: Record<string, string>;
  setValues: (v: Record<string, string>) => void;
}) {
  const [parsing, setParsing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (!item.type.startsWith("image/")) continue;
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result as string;
        setPreview(dataUrl);
        setParsing(true);
        setError(null);
        try {
          const res = await apiFetch("/journal/parse-screenshot", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: dataUrl }),
          });
          if (!res.ok) throw new Error("Parse fehlgeschlagen");
          const data = await res.json();

          const updates: Record<string, string> = { ...values };
          if (data.entry_price) updates.entry_price = String(data.entry_price);
          if (data.stop_price) updates.stop_price = String(data.stop_price);
          if (data.direction) updates.bias = data.direction === "long" ? "Long" : "Short";
          if (data.lots) updates.user_lots = String(data.lots);
          if (data.target_price) updates.user_tp = String(data.target_price);
          setValues(updates);
        } catch {
          setError("Screenshot konnte nicht gelesen werden. Bitte Entry + Stop manuell eingeben.");
        } finally {
          setParsing(false);
        }
      };
      reader.readAsDataURL(file);
      break;
    }
  }

  return (
    <div
      onPaste={handlePaste}
      tabIndex={0}
      className="rounded-xl border-2 border-dashed border-white/20 p-4 text-center focus:border-white/40 focus:outline-none transition cursor-pointer"
    >
      {preview ? (
        <div className="space-y-2">
          <img src={preview} alt="Trade Screenshot" className="mx-auto max-h-40 rounded-lg" />
          {parsing && (
            <p className="text-sm text-amber-300 animate-pulse">Screenshot wird analysiert…</p>
          )}
          {error && <p className="text-sm text-red-400">{error}</p>}
          {!parsing && !error && (
            <p className="text-sm text-emerald-400">Werte erkannt und eingetragen</p>
          )}
        </div>
      ) : (
        <div className="py-2">
          <p className="text-sm text-white/50">
            MetaTrader-Screenshot einfügen (<kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs">⌘V</kbd>)
          </p>
          <p className="mt-1 text-xs text-white/30">
            Das LLM liest Entry, Stop und Richtung automatisch aus
          </p>
        </div>
      )}
    </div>
  );
}

/* ── Chart-Screenshot-Paste für Steps 2+3 ───────────────── */

function ChartPaste({
  market,
  values,
  setValues,
  stepIndex,
}: {
  market: MarketConfig;
  values: Record<string, string>;
  setValues: (v: Record<string, string>) => void;
  stepIndex: number;
}) {
  const [parsing, setParsing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (!item.type.startsWith("image/")) continue;
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result as string;
        setPreview(dataUrl);
        setParsing(true);
        setError(null);
        setResult(null);
        try {
          const res = await apiFetch("/prep/parse-chart", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: dataUrl, symbol: market.symbol }),
          });
          if (!res.ok) throw new Error("Parse fehlgeschlagen");
          const data = await res.json();

          const updates: Record<string, string> = { ...values };
          const filled: string[] = [];

          if (data.asia_high != null) {
            updates.asia_high = String(data.asia_high);
            filled.push(`Hoch: ${data.asia_high}`);
          }
          if (data.asia_low != null) {
            updates.asia_low = String(data.asia_low);
            filled.push(`Tief: ${data.asia_low}`);
          }
          if (data.bias) {
            updates.bias = data.bias === "long" ? "Long" : "Short";
            filled.push(`Bias: ${updates.bias}`);
          }
          setValues(updates);
          setResult(filled.length > 0 ? filled.join(" · ") : "Keine Werte erkannt");
        } catch {
          setError("Chart konnte nicht gelesen werden. Bitte Werte manuell eingeben.");
        } finally {
          setParsing(false);
        }
      };
      reader.readAsDataURL(file);
      break;
    }
  }

  const label = stepIndex === 1
    ? "Asia-Range (Hoch + Tief)"
    : "Bias (Long/Short)";

  return (
    <div
      onPaste={handlePaste}
      tabIndex={0}
      className="rounded-xl border-2 border-dashed border-white/20 p-4 text-center focus:border-white/40 focus:outline-none transition cursor-pointer"
    >
      {preview ? (
        <div className="space-y-2">
          <img src={preview} alt="Chart Screenshot" className="mx-auto max-h-40 rounded-lg" />
          {parsing && (
            <p className="text-sm text-amber-300 animate-pulse">Chart wird analysiert…</p>
          )}
          {error && <p className="text-sm text-red-400">{error}</p>}
          {result && !parsing && (
            <p className="text-sm text-emerald-400">{result}</p>
          )}
        </div>
      ) : (
        <div className="py-2">
          <p className="text-sm text-white/50">
            TradingView-Screenshot einfügen (<kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs">⌘V</kbd>)
          </p>
          <p className="mt-1 text-xs text-white/30">
            Das LLM liest {label} automatisch aus dem Chart
          </p>
        </div>
      )}
    </div>
  );
}

/* ── Chart-Analyse-Panel ─────────────────────────────────── */

function ChartAnalysis({
  market,
  values,
  guidance,
}: {
  market: MarketConfig;
  values: Record<string, string>;
  guidance: TimeGuidance;
}) {
  const [analyzing, setAnalyzing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (!item.type.startsWith("image/")) continue;
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result as string;
        setPreview(dataUrl);
        setAnalyzing(true);
        setError(null);
        setAnalysis(null);
        try {
          const res = await apiFetch("/prep/analyze-chart", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              image: dataUrl,
              symbol: market.symbol,
              bias: values.bias || "",
              asia_high: values.asia_high ? parseFloat(values.asia_high) : null,
              asia_low: values.asia_low ? parseFloat(values.asia_low) : null,
              phase: guidance.phase,
              phase_warning: guidance.warning,
            }),
          });
          if (!res.ok) throw new Error("Analyse fehlgeschlagen");
          const data = await res.json();
          setAnalysis(data.analysis);
        } catch {
          setError("Chart konnte nicht analysiert werden.");
        } finally {
          setAnalyzing(false);
        }
      };
      reader.readAsDataURL(file);
      break;
    }
  }

  return (
    <div className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-sm">🔍</span>
        <h3 className="text-sm font-semibold text-white/80">Chart analysieren</h3>
        <span className="text-xs text-white/40">– TradingView-Screenshot einfügen</span>
      </div>

      <div
        onPaste={handlePaste}
        tabIndex={0}
        className="rounded-xl border-2 border-dashed border-white/20 p-4 text-center focus:border-white/40 focus:outline-none transition cursor-pointer"
      >
        {preview ? (
          <div className="space-y-3">
            <img src={preview} alt="Chart" className="mx-auto max-h-48 rounded-lg" />
            {analyzing && (
              <p className="text-sm text-amber-300 animate-pulse">Chart wird analysiert…</p>
            )}
            {error && <p className="text-sm text-red-400">{error}</p>}
            {analysis && (
              <div className="rounded-xl bg-white/5 p-4 text-left ring-1 ring-white/10 space-y-2">
                {analysis.split("\n").filter(Boolean).map((line, i) => {
                  const isEntry = line.includes("Entry:");
                  const isYes = line.includes("✅");
                  const isNo = line.includes("❌");
                  const isWarning = line.includes("⚠");
                  return (
                    <p
                      key={i}
                      className={`text-sm ${
                        isEntry
                          ? isYes
                            ? "text-emerald-300 font-semibold text-base mt-2 pt-2 border-t border-white/10"
                            : isNo
                            ? "text-red-300 font-semibold text-base mt-2 pt-2 border-t border-white/10"
                            : "text-white/80 font-semibold"
                          : isWarning
                          ? "text-amber-300"
                          : "text-white/70"
                      }`}
                    >
                      {line}
                    </p>
                  );
                })}
              </div>
            )}
            {!analyzing && (
              <p className="text-xs text-white/30">Neuen Screenshot einfügen für neue Analyse</p>
            )}
          </div>
        ) : (
          <div className="py-3">
            <p className="text-sm text-white/50">
              Chart-Screenshot einfügen (<kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs">⌘V</kbd>)
            </p>
            <p className="mt-1 text-xs text-white/30">
              Das LLM analysiert den Chart basierend auf deinem Bias, Asia-Range und der aktuellen Tagesphase
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Hauptkomponente ─────────────────────────────────────── */

export default function PrepChecklist() {
  const [market, setMarket] = useState<MarketConfig | null>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [stopped, setStopped] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  useEffect(() => {
    if (!market) { setQuote(null); return; }
    setQuoteLoading(true);
    apiFetch(`/quote/${market.symbol}`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((q: Quote) => setQuote(q))
      .catch(() => setQuote(null))
      .finally(() => setQuoteLoading(false));
  }, [market]);

  const guidance = getTimeGuidance(new Date().getHours());
  const steps = market ? buildSteps(market, guidance) : [];
  const step = steps[currentStep];

  const rangePips =
    market && values.asia_high && values.asia_low
      ? Math.round(Math.abs(parseFloat(values.asia_high) - parseFloat(values.asia_low)) * market.pipMultiplier)
      : null;

  const rangeOk =
    market && rangePips !== null && rangePips >= market.rangeMin && rangePips <= market.rangeMax;

  function handleNext() {
    if (currentStep < steps.length - 1) {
      setCurrentStep((s) => s + 1);
    } else {
      setCompleted(true);
    }
  }

  function handleStop() {
    setStopped(true);
  }

  function handleReset() {
    setMarket(null);
    setCurrentStep(0);
    setValues({});
    setStopped(false);
    setCompleted(false);
  }

  /* ── Markt-Auswahl ──────────────────────────────────────── */
  if (!market) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Session Prep</h1>
          <p className="mt-1 text-sm text-white/50">
            Welchen Markt willst du heute traden?
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {MARKETS.map((m) => {
            const borderColor =
              m.color === "fuchsia"
                ? "ring-fuchsia-500/40 hover:ring-fuchsia-400/60"
                : "ring-amber-500/40 hover:ring-amber-400/60";
            const accentText =
              m.color === "fuchsia" ? "text-fuchsia-300" : "text-amber-300";

            return (
              <button
                key={m.key}
                onClick={() => setMarket(m)}
                className={`rounded-2xl bg-white/5 p-6 text-left ring-1 transition ${borderColor}`}
              >
                <p className={`text-lg font-semibold ${accentText}`}>{m.label}</p>
                <p className="mt-1 text-sm text-white/70">{m.symbol}</p>
                <p className="mt-3 text-xs text-white/40">{m.description}</p>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const accentColor = market.color === "fuchsia" ? "fuchsia" : "amber";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Session Prep</h1>
          <p className="mt-1 text-sm text-white/50">
            {market.label} · {market.symbol}
            {quote && !quoteLoading && (
              <span className="ml-2 text-emerald-400">{quote.price} (live)</span>
            )}
            {quoteLoading && <span className="ml-2 text-white/30">Kurs laden…</span>}
          </p>
        </div>
        <button
          onClick={handleReset}
          className="rounded-lg bg-white/10 px-4 py-2 text-sm hover:bg-white/20 transition"
        >
          {stopped || completed ? "Neu starten" : "Markt wechseln"}
        </button>
      </div>

      {/* Progress */}
      <div className="flex gap-1">
        {steps.map((_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition ${
              i < currentStep
                ? "bg-emerald-500"
                : i === currentStep && !stopped
                ? accentColor === "fuchsia"
                  ? "bg-fuchsia-400"
                  : "bg-amber-400"
                : stopped && i === currentStep
                ? "bg-red-400"
                : "bg-white/10"
            }`}
          />
        ))}
      </div>

      {/* Time Guidance Banner */}
      {!stopped && !completed && (
        <div className="rounded-xl bg-white/5 p-4 ring-1 ring-white/10">
          <div className="flex items-center gap-2">
            <span className="text-sm">🕐</span>
            <span className={`text-sm font-semibold ${guidance.phaseColor}`}>{guidance.phase}</span>
          </div>
          <p className="mt-1 text-sm text-white/60">
            Bias-Quelle: {guidance.biasSource}
          </p>
          {guidance.warning && (
            <p className="mt-2 text-sm text-amber-300/80">⚠ {guidance.warning}</p>
          )}
        </div>
      )}

      {/* Chart Analysis – immer sichtbar solange Prep läuft */}
      {!stopped && !completed && (
        <ChartAnalysis market={market} values={values} guidance={guidance} />
      )}

      {/* Stopped state */}
      {stopped && (
        <div className="rounded-2xl border border-amber-300/20 bg-amber-500/10 p-8 text-center">
          <p className="text-3xl font-bold text-amber-200">Kein Trade</p>
          <p className="mt-3 text-white/60">
            Disziplin bedeutet: nicht jeden Tag traden, sondern nur wenn alles passt.
          </p>
          <p className="mt-4 text-sm text-white/40">
            Mach trotzdem einen Screenshot und schreib ins Journal warum kein Trade.
          </p>
        </div>
      )}

      {/* Completed state */}
      {completed && (
        <div className="rounded-2xl border border-emerald-300/20 bg-emerald-500/10 p-8 text-center">
          <p className="text-3xl font-bold text-emerald-200">Trade läuft!</p>
          <p className="mt-3 text-white/60">
            Jetzt abwarten. Wenn die Killzone vorbei ist, alles schließen was noch offen ist.
          </p>
          <CalcPanel market={market} quote={quote} values={values} />
        </div>
      )}

      {/* Current step */}
      {!stopped && !completed && step && (
        <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10 space-y-5">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
                accentColor === "fuchsia"
                  ? "bg-fuchsia-500/20 text-fuchsia-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              {currentStep + 1}
            </span>
            <h2 className="text-xl font-semibold">{step.title}</h2>
          </div>

          <ul className="space-y-2">
            {step.instructions.map((text, i) =>
              text === "" ? (
                <li key={i} className="h-2" />
              ) : (
                <li key={i} className="flex gap-2 text-sm text-white/80">
                  <span className="mt-0.5 text-white/30">→</span>
                  <span>{text}</span>
                </li>
              ),
            )}
          </ul>

          {step.inputs && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {step.inputs.map((inp) => (
                <div key={inp.key}>
                  <label className="mb-1 block text-xs text-white/50">{inp.label}</label>
                  {inp.type === "select" ? (
                    <select
                      value={values[inp.key] ?? ""}
                      onChange={(e) => setValues({ ...values, [inp.key]: e.target.value })}
                      className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm ring-1 ring-white/10"
                    >
                      <option value="" className="bg-[#3d0069]">Wählen…</option>
                      {inp.options?.map((o) => (
                        <option key={o} value={o} className="bg-[#3d0069]">{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={inp.type}
                      step={inp.step ?? "0.001"}
                      value={values[inp.key] ?? ""}
                      onChange={(e) => setValues({ ...values, [inp.key]: e.target.value })}
                      className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm ring-1 ring-white/10"
                    />
                  )}
                </div>
              ))}

              {currentStep === 1 && rangePips !== null && (
                <div>
                  <label className="mb-1 block text-xs text-white/50">Range (berechnet)</label>
                  <div
                    className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${
                      rangeOk
                        ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
                        : "bg-red-500/10 text-red-300 ring-red-500/30"
                    }`}
                  >
                    {rangePips} Pips {rangeOk ? "✓" : "✕"}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Chart-Paste für Steps 2+3 (Asia-Range + Bias) */}
          {(currentStep === 1 || currentStep === 2) && (
            <ChartPaste market={market} values={values} setValues={setValues} stepIndex={currentStep} />
          )}

          {/* Screenshot-Paste + Auto-Rechner */}
          {step.hasCalc && (
            <>
              <ScreenshotPaste values={values} setValues={setValues} />
              <CalcPanel market={market} quote={quote} values={values} />
            </>
          )}

          {step.decision ? (
            <div className="flex flex-wrap gap-3">
              <button
                onClick={handleNext}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-medium hover:bg-emerald-500 transition"
              >
                {step.decision.yes}
              </button>
              <button
                onClick={step.decision.noAction === "stop" ? handleStop : handleNext}
                className="rounded-xl bg-white/10 px-5 py-2.5 text-sm font-medium hover:bg-white/20 transition"
              >
                {step.decision.no}
              </button>
            </div>
          ) : (
            <button
              onClick={handleNext}
              className={`rounded-xl px-5 py-2.5 text-sm font-medium transition ${
                accentColor === "fuchsia"
                  ? "bg-fuchsia-600 hover:bg-fuchsia-500"
                  : "bg-amber-600 hover:bg-amber-500"
              }`}
            >
              {currentStep === steps.length - 1 ? "Trade läuft!" : "Weiter →"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
