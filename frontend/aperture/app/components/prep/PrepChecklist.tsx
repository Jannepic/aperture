"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

/* ── Session-Konfigurationen ─────────────────────────────── */

interface SessionConfig {
  key: string;
  label: string;
  symbol: string;
  timeLabel: string;
  startHour: number;
  endHour: number;
  flatTime: string;
  prepMinutesBefore: number;
  pipMultiplier: number;
  pipSize: number;
  pipTip: string;
  maxStopPips: number;
  rangeMin: number;
  rangeMax: number;
  asiaStart: string;
  asiaEnd: string;
  color: string;
}

const SESSIONS: SessionConfig[] = [
  {
    key: "gbpjpy-morning",
    label: "London Morning",
    symbol: "GBPJPY",
    timeLabel: "09:00–11:30",
    startHour: 9,
    endHour: 11,
    flatTime: "11:30",
    prepMinutesBefore: 5,
    pipMultiplier: 100,
    pipSize: 0.01,
    pipTip: "Bei GBPJPY sind Pips die letzten 2 Stellen vor dem Komma. Hoch 212.500 − Tief 212.300 = 20 Pips.",
    maxStopPips: 50,
    rangeMin: 20,
    rangeMax: 100,
    asiaStart: "01:00",
    asiaEnd: "08:59",
    color: "fuchsia",
  },
  {
    key: "xauusd-evening",
    label: "US Session (Gold)",
    symbol: "XAUUSD",
    timeLabel: "17:00–19:00",
    startHour: 17,
    endHour: 19,
    flatTime: "19:00",
    prepMinutesBefore: 5,
    pipMultiplier: 10,
    pipSize: 0.1,
    pipTip: "Bei Gold (XAUUSD) ist 1 Pip = 0.10 USD. Also 2650.00 → 2651.00 = 10 Pips, 2650.00 → 2650.50 = 5 Pips.",
    maxStopPips: 80,
    rangeMin: 30,
    rangeMax: 200,
    asiaStart: "01:00",
    asiaEnd: "08:59",
    color: "amber",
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

/* ── Steps pro Session generieren ────────────────────────── */

interface Step {
  title: string;
  instructions: string[];
  inputs?: { key: string; label: string; type: "number" | "select" | "text"; options?: string[]; step?: string }[];
  decision?: { yes: string; no: string; noAction: "stop" | "next" };
  hasCalc?: boolean;
}

function buildSteps(s: SessionConfig): Step[] {
  return [
    {
      title: "Chart öffnen",
      instructions: [
        `Öffne ${s.symbol} im 5-Minuten-Chart auf TradingView.`,
        "Zoom raus, bis du die ganze Nacht siehst (ab 01:00).",
        "Der Trendflow-Indikator sollte aktiv sein (farbige Boxen + Hintergründe sichtbar).",
      ],
    },
    {
      title: "Asia-Range ablesen",
      instructions: [
        `Schau auf die Kerzen zwischen ${s.asiaStart} und ${s.asiaEnd} (die Asia-Killzone).`,
        "Halte das Fadenkreuz auf den höchsten Punkt → lies den Preis rechts ab.",
        "Halte das Fadenkreuz auf den tiefsten Punkt → lies den Preis rechts ab.",
        `Tipp: ${s.pipTip}`,
      ],
      inputs: [
        { key: "asia_high", label: "Asia-Hoch", type: "number", step: "0.01" },
        { key: "asia_low", label: "Asia-Tief", type: "number", step: "0.01" },
      ],
      decision: {
        yes: `Range ist ${s.rangeMin}–${s.rangeMax} Pips → weiter`,
        no: `Range < ${s.rangeMin} oder > ${s.rangeMax} Pips → KEIN TRADE`,
        noAction: "stop",
      },
    },
    {
      title: "Bias bestimmen",
      instructions: [
        `Erste Kerze um ${s.asiaStart}: wo hat sie geöffnet?`,
        `Letzte Kerze um ${s.asiaEnd}: wo hat sie geschlossen?`,
        "Close HÖHER als Open → LONG-Bias (du suchst Kaufgelegenheiten)",
        "Close TIEFER als Open → SHORT-Bias (du suchst Verkaufsgelegenheiten)",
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
      title: `Einstieg + Stop eingeben`,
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
        no: `Kein Retest bis ${s.flatTime} → KEIN TRADE`,
        noAction: "stop",
      },
    },
    {
      title: "Order aufgeben",
      instructions: [
        "Geh in MetaTrader → Neue Order.",
        `Symbol: ${s.symbol}`,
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
        `Oder ${s.flatTime} und der Trade läuft noch → ALLES SCHLIESSEN.`,
        "Ab 1.0R Gewinn: Stop auf Entry verschieben (Breakeven).",
        "",
        "Danach: Screenshot vom MetaTrader → in Aperture Journal einfügen (⌘V).",
      ],
    },
  ];
}

/* ── Rechner-Komponente ──────────────────────────────────── */

function CalcPanel({
  session,
  quote,
  values,
}: {
  session: SessionConfig;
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
  const stopPips = Math.round(stopDistPrice / session.pipSize);
  const lots = Math.floor((riskEur / (stopPips * pipValueEur)) * 100) / 100;
  const tpDistPrice = stopDistPrice * 1.5;
  const tp = isLong ? entry + tpDistPrice : entry - tpDistPrice;
  const digits = quote?.digits ?? (session.symbol === "GBPJPY" ? 3 : 2);
  const riskActual = Math.round(stopPips * pipValueEur * lots * 100) / 100;

  const stopOk = stopPips <= session.maxStopPips;
  const directionOk = isLong ? stop < entry : stop > entry;

  return (
    <div className="rounded-xl bg-white/5 p-4 ring-1 ring-white/10 space-y-3">
      <p className="text-xs font-medium text-white/50 uppercase tracking-wider">
        Auto-Rechner ({session.symbol})
      </p>

      {!directionOk && (
        <div className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300 ring-1 ring-red-500/30">
          Stop liegt auf der falschen Seite! {isLong ? "Long → Stop muss UNTER Entry" : "Short → Stop muss ÜBER Entry"}.
        </div>
      )}

      {directionOk && !stopOk && (
        <div className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300 ring-1 ring-red-500/30">
          Stop zu groß: {stopPips} Pips (max. {session.maxStopPips}). KEIN TRADE.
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
          <p>Reward: {(tpDistPrice / session.pipSize).toFixed(0)} Pips</p>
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
          {values.user_tp && Math.abs(parseFloat(values.user_tp) - tp) > session.pipSize * 2 && (
            <p>TP: {values.user_tp} → empfohlen: <strong>{tp.toFixed(digits)}</strong> (1.5R)</p>
          )}
          {!values.user_tp && <p>Kein TP gesetzt → empfohlen: <strong>{tp.toFixed(digits)}</strong></p>}
          {parseFloat(values.user_lots) === lots && values.user_tp && Math.abs(parseFloat(values.user_tp) - tp) <= session.pipSize * 2 && (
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
  session,
  values,
  setValues,
}: {
  session: SessionConfig;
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
  session,
  values,
  setValues,
  stepIndex,
}: {
  session: SessionConfig;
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
            body: JSON.stringify({ image: dataUrl, symbol: session.symbol }),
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

/* ── Hauptkomponente ─────────────────────────────────────── */

export default function PrepChecklist() {
  const [session, setSession] = useState<SessionConfig | null>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [stopped, setStopped] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  useEffect(() => {
    if (!session) { setQuote(null); return; }
    setQuoteLoading(true);
    apiFetch(`/quote/${session.symbol}`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((q: Quote) => setQuote(q))
      .catch(() => setQuote(null))
      .finally(() => setQuoteLoading(false));
  }, [session]);

  const steps = session ? buildSteps(session) : [];
  const step = steps[currentStep];

  const rangePips =
    session && values.asia_high && values.asia_low
      ? Math.round(Math.abs(parseFloat(values.asia_high) - parseFloat(values.asia_low)) * session.pipMultiplier)
      : null;

  const rangeOk =
    session && rangePips !== null && rangePips >= session.rangeMin && rangePips <= session.rangeMax;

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
    setSession(null);
    setCurrentStep(0);
    setValues({});
    setStopped(false);
    setCompleted(false);
  }

  const now = new Date();
  const hours = now.getHours();

  function suggestedSession(): SessionConfig | null {
    if (hours >= 8 && hours < 12) return SESSIONS[0];
    if (hours >= 16 && hours < 20) return SESSIONS[1];
    return null;
  }

  const suggested = suggestedSession();

  /* ── Session-Auswahl ──────────────────────────────────── */
  if (!session) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Session Prep</h1>
          <p className="mt-1 text-sm text-white/50">
            Wähle deine Trading-Session – die Checkliste passt sich automatisch an.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {SESSIONS.map((s) => {
            const isSuggested = suggested?.key === s.key;
            const borderColor =
              s.color === "fuchsia"
                ? "ring-fuchsia-500/40 hover:ring-fuchsia-400/60"
                : "ring-amber-500/40 hover:ring-amber-400/60";
            const bgColor =
              s.color === "fuchsia" ? "bg-fuchsia-500/10" : "bg-amber-500/10";
            const accentText =
              s.color === "fuchsia" ? "text-fuchsia-300" : "text-amber-300";

            return (
              <button
                key={s.key}
                onClick={() => setSession(s)}
                className={`rounded-2xl p-6 text-left ring-1 transition ${borderColor} ${
                  isSuggested ? bgColor : "bg-white/5"
                }`}
              >
                {isSuggested && (
                  <span className={`mb-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${bgColor} ${accentText}`}>
                    Jetzt empfohlen
                  </span>
                )}
                <p className={`text-lg font-semibold ${accentText}`}>{s.label}</p>
                <p className="mt-1 text-sm text-white/70">
                  {s.symbol} · {s.timeLabel} (Berlin)
                </p>
                <p className="mt-3 text-xs text-white/40">
                  {s.symbol === "GBPJPY"
                    ? "London-Killzone, Asia-Ausbruch, enge Ranges"
                    : "US-Session, Gold-Volatilität, größere Moves"}
                </p>
              </button>
            );
          })}
        </div>

        {!suggested && (
          <div className="rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm text-white/50">
            Aktuell keine aktive Killzone – du kannst trotzdem eine Session zur Vorbereitung wählen.
          </div>
        )}
      </div>
    );
  }

  /* ── Zeitwarnungen ────────────────────────────────────── */
  const tooEarly = hours < session.startHour - 1;
  const tooLate = hours >= session.endHour;
  const accentColor = session.color === "fuchsia" ? "fuchsia" : "amber";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Session Prep</h1>
          <p className="mt-1 text-sm text-white/50">
            {session.label} · {session.symbol} · {session.timeLabel}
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
          {stopped || completed ? "Neu starten" : "Session wechseln"}
        </button>
      </div>

      {tooEarly && (
        <div className="rounded-xl border border-blue-300/20 bg-blue-500/10 px-5 py-3 text-sm text-blue-100">
          Noch zu früh für die {session.label}. Komm ab {session.startHour - 1}:{String(60 - session.prepMinutesBefore).padStart(2, "0")} zurück.
        </div>
      )}
      {tooLate && (
        <div className="rounded-xl border border-amber-300/20 bg-amber-500/10 px-5 py-3 text-sm text-amber-100">
          Die {session.label} Killzone ist vorbei (nach {session.endHour}:00). Nächste Session abwarten!
        </div>
      )}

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

      {/* Stopped state */}
      {stopped && (
        <div className="rounded-2xl border border-amber-300/20 bg-amber-500/10 p-8 text-center">
          <p className="text-3xl font-bold text-amber-200">Kein Trade diese Session</p>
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
            Jetzt abwarten. Um {session.flatTime} alles schließen was noch offen ist.
          </p>
          <CalcPanel session={session} quote={quote} values={values} />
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
            <ChartPaste session={session} values={values} setValues={setValues} stepIndex={currentStep} />
          )}

          {/* Screenshot-Paste + Auto-Rechner */}
          {step.hasCalc && (
            <>
              <ScreenshotPaste session={session} values={values} setValues={setValues} />
              <CalcPanel session={session} quote={quote} values={values} />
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
