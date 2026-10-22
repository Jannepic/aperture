"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import LiveChart, {
  DEFAULT_LAYERS,
  type ChartRange,
  type ChartTimeframe,
  type Layers,
  type LiveCandle,
  type LiveSession,
  type MarketOpen,
  type DaySignal,
} from "@/app/components/live/LiveChart";
import LayerPanel, { loadLayers } from "@/app/components/live/LayerPanel";
import { humanizeFeatures, marketLabel, type StoredStrategy } from "@/app/components/strategies/types";

type LiveResponse = {
  mode?: "replay";
  date?: string;
  generated_at?: string;
  source: string;
  symbol: string;
  symbols: string[];
  timezone: string;
  candles: LiveCandle[];
  sessions: LiveSession[];
  opens?: MarketOpen[];
  signals?: DaySignal[];
  instrument?: { symbol: string; label: string; pip: number; unit: string; digits: number; source: string };
};

const STATUS_STYLE: Record<string, string> = {
  open: "bg-sky-400/15 text-sky-200 ring-sky-300/30",
  waiting_breakout: "bg-amber-400/15 text-amber-100 ring-amber-300/30",
  range_building: "bg-fuchsia-400/15 text-fuchsia-100 ring-fuchsia-300/30",
  error: "bg-red-500/15 text-red-100 ring-red-300/30",
};

async function load<T>(path: string): Promise<T | null> {
  try {
    const res = await apiFetch(path);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function loadWithError<T>(path: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await apiFetch(path);
    if (res.ok) return { data: await res.json(), error: null };
    const body = await res.json().catch(() => null);
    return { data: null, error: typeof body?.detail === "string" ? body.detail : `Fehler ${res.status}` };
  } catch {
    return { data: null, error: "Backend nicht erreichbar" };
  }
}

function shiftTradingDay(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  do {
    d.setUTCDate(d.getUTCDate() + Math.sign(n));
  } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

const FIRST_DAY = "2000-01-03";
const LAST_DAY = "2025-12-31";

// options = sinnvolle Kerzengrößen je Zeitraum (1m über 5 Tage wären ~7.000 Kerzen – unlesbar und langsam)
const RANGES: { value: ChartRange; label: string; title: string; timeframe: ChartTimeframe; options: ChartTimeframe[] }[] = [
  { value: "session", label: "Sitzung", title: "Zeitfenster deiner Strategie (Spanne bis nach flat)", timeframe: 5, options: [1, 3, 5, 15] },
  { value: "1d", label: "1 Tag", title: "Letzte 24 Stunden", timeframe: 5, options: [5, 15, 60] },
  { value: "3d", label: "3 Tage", title: "Letzte 72 Stunden", timeframe: 15, options: [5, 15, 60] },
  { value: "all", label: "Alle", title: "Alle verfügbaren Kerzen (~5 Handelstage)", timeframe: 60, options: [15, 60] },
];
const TIMEFRAMES: { value: ChartTimeframe; label: string }[] = [
  { value: 1, label: "1m" },
  { value: 3, label: "3m" },
  { value: 5, label: "5m" },
  { value: 15, label: "15m" },
  { value: 60, label: "1h" },
];

// Eine Gruppe der Steuerleiste: kleine Überschrift + Inhalt; der Hinweis erscheint beim Drüberfahren
function Control({ label, hint, plain, children }: { label: string; hint: string; plain?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1" title={hint}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/45">{label}</span>
      {plain ? children : <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1 ring-1 ring-white/10">{children}</div>}
    </div>
  );
}

const toggle = (active: boolean) =>
  `rounded-md px-3 py-1 text-sm transition ${active ? "bg-white/15 font-medium text-white" : "text-white/60 hover:text-white"}`;


export default function LivePanel({ initialReplayDate }: { initialReplayDate?: string }) {
  const [mode, setMode] = useState<"live" | "replay">(initialReplayDate ? "replay" : "live");
  const [replayDate, setReplayDate] = useState(initialReplayDate ?? LAST_DAY);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [strategies, setStrategies] = useState<StoredStrategy[] | null>(null);
  const [strategyId, setStrategyId] = useState("");
  const [symbols, setSymbols] = useState<string[]>(["GBPUSD", "USDJPY"]);
  const [symbol, setSymbol] = useState("GBPUSD");
  const [range, setRange] = useState<ChartRange>("session");
  const [timeframe, setTimeframe] = useState<ChartTimeframe>(5);
  const [live, setLive] = useState<LiveResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);

  // Gespeicherte Ebenen-Auswahl erst im Browser laden (auf dem Server gibt es keinen localStorage)
  useEffect(() => {
    const stored = loadLayers();
    const timer = setTimeout(() => setLayers(stored), 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    load<StoredStrategy[]>("/strategies").then((s) => {
      if (cancelled) return;
      setStrategies(s ?? []);
      if (s?.[0]) setStrategyId(s[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!strategyId) return;
    let cancelled = false;
    if (mode === "replay") {
      loadWithError<LiveResponse>(`/replay/${strategyId}?day=${replayDate}&symbol=${symbol}`).then(({ data, error }) => {
        if (cancelled) return;
        setLive(data);
        setReplayError(error);
        setFailed(false);
        if (data?.symbols) setSymbols(data.symbols);
      });
      return () => {
        cancelled = true;
      };
    }
    const tick = () => {
      load<LiveResponse>(`/live/${strategyId}?symbol=${symbol}`).then((data) => {
        if (cancelled) return;
        setLive(data);
        setFailed(!data);
        if (data?.symbols) setSymbols(data.symbols);
      });
    };
    tick();
    const timer = setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [strategyId, symbol, reloadKey, mode, replayDate]);

  const current =
    live?.symbol === symbol && (mode === "replay" ? live.mode === "replay" && live.date === replayDate : live.mode !== "replay")
      ? live
      : null;
  const ranges =
    mode === "replay"
      ? RANGES.filter((r) => r.value === "session" || r.value === "1d").map((r) =>
          r.value === "1d" ? { ...r, label: "Ganzer Tag", title: "Alle Kerzen dieses Tages" } : r,
        )
      : RANGES;

  return (
    <section id="chart" className="mt-5 scroll-mt-6 rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur-xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            {mode === "live" ? (
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
              </span>
            ) : (
              <span className="text-fuchsia-300">⟲</span>
            )}
            {mode === "live" ? "Live-Markt" : "Replay: ein Tag aus der Vergangenheit"}
          </h2>
          <p className="mt-1 text-xs text-white/50">
            {mode === "live"
              ? "1-Minuten-Kerzen der letzten Tage, aktualisiert jede Minute · Yahoo Finance (ggf. leicht verzögert) · Strategie entscheidet auf 5m (●) · nur Anzeige, keine Orders"
              : "Historische 1-Minuten-Kurse (HistData) · dieselbe Logik wie im Backtest (auf 5m ●) · Ergebnis in R ohne Kosten (der Backtest zieht zusätzlich 1 Pip ab)"}
          </p>
        </div>
      </div>

      {/* Steuerleiste: jede Gruppe mit Überschrift, damit klar ist, wofür sie da ist */}
      <div className="mt-5 flex flex-wrap items-end gap-x-3 gap-y-3">
        <Control label="Ansicht" hint="Live = aktuelle Kurse der letzten Tage · Replay = ein beliebiger Tag 2000–2025">
          <button onClick={() => setMode("live")} className={toggle(mode === "live")}>Live</button>
          <button
            onClick={() => {
              setMode("replay");
              if (range !== "session" && range !== "1d") { setRange("session"); setTimeframe(5); }
            }}
            className={toggle(mode === "replay")}
          >
            Replay
          </button>
        </Control>

        {mode === "replay" && (
          <Control label="Tag" hint="Welcher Handelstag angezeigt wird – ‹ › springt zum vorherigen/nächsten (ohne Wochenende)">
            <button
              onClick={() => setReplayDate((d) => (d > FIRST_DAY ? shiftTradingDay(d, -1) : d))}
              className="rounded-md px-2 py-1 text-sm text-white/70 hover:bg-white/10 hover:text-white"
              title="Vorheriger Handelstag"
            >
              ‹
            </button>
            <input
              type="date"
              min={FIRST_DAY}
              max={LAST_DAY}
              value={replayDate}
              onChange={(e) => e.target.value && setReplayDate(e.target.value)}
              className="rounded-md bg-transparent px-1 py-1 text-sm text-white [color-scheme:dark] focus:outline-none"
            />
            <button
              onClick={() => setReplayDate((d) => (d < LAST_DAY ? shiftTradingDay(d, 1) : d))}
              className="rounded-md px-2 py-1 text-sm text-white/70 hover:bg-white/10 hover:text-white"
              title="Nächster Handelstag"
            >
              ›
            </button>
          </Control>
        )}

        <Control label="Markt" hint="Welches Währungspaar im Chart gezeigt wird">
          {symbols.map((sym) => (
            <button key={sym} onClick={() => setSymbol(sym)} className={toggle(sym === symbol)} title={sym}>{marketLabel(sym)}</button>
          ))}
        </Control>

        <Control label="Zeitraum" hint="Wie viel Zeit der Chart zeigt – „Sitzung“ = Zeitfenster deiner Strategie">
          {ranges.map((r) => (
            <button key={r.value} onClick={() => { setRange(r.value); setTimeframe(r.timeframe); }} className={toggle(range === r.value)} title={r.title}>{r.label}</button>
          ))}
        </Control>

        <Control label="Kerzengröße" hint="Wie viele Minuten eine Kerze zusammenfasst · ● = Kerzengröße, auf der die Strategie entscheidet">
          {TIMEFRAMES.filter((t) => (RANGES.find((r) => r.value === range)?.options ?? []).includes(t.value)).map((t) => (
            <button
              key={t.value}
              onClick={() => setTimeframe(t.value)}
              className={toggle(timeframe === t.value)}
              title={t.value === 5 ? "Kerzengröße, auf der die Strategie entscheidet" : `${t.value} Minuten pro Kerze`}
            >
              {t.label}
              {t.value === 5 && <span className="ml-1 text-[10px] text-fuchsia-200/80">●</span>}
            </button>
          ))}
        </Control>

        {strategies && strategies.length > 0 && (
          <Control label="Strategie" hint="Deren Regeln (Spanne, Trigger, Trades) im Chart eingezeichnet werden" plain>
            <select
              value={strategyId}
              onChange={(e) => setStrategyId(e.target.value)}
              className="max-w-[260px] truncate rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm text-white [color-scheme:dark]"
            >
              {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Control>
        )}

        <Control label={"\u00a0"} hint="Daten jetzt neu laden (sonst automatisch jede Minute)" plain>
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-sm ring-1 ring-white/15 transition hover:bg-white/15"
            aria-label="Jetzt aktualisieren"
          >
            ↻ Aktualisieren
          </button>
        </Control>
      </div>

      {strategies?.length === 0 && (
        <p className="mt-6 text-sm text-white/60">
          <Link href="/strategies" className="underline hover:text-white">Lege zuerst eine Strategie an →</Link>
        </p>
      )}
      {failed && mode === "live" && <p className="mt-6 text-sm text-red-200">Live-Daten konnten nicht geladen werden. Läuft das Backend?</p>}
      {mode === "replay" && replayError && (
        <p className="mt-6 rounded-xl border border-amber-300/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          {replayError} – mit ‹ › zum nächsten Handelstag springen.
        </p>
      )}
      {strategies && strategies.length > 0 && !current && !failed && !(mode === "replay" && replayError) && (
        <p className="mt-6 animate-pulse text-sm text-white/50">
          Lade {symbol}{mode === "replay" ? ` am ${new Date(replayDate).toLocaleDateString("de-DE")}` : ""} …
        </p>
      )}

      {current && (
        <div className="mt-5">
          {/* Status der Strategie für diesen Markt */}
          <div className="mb-3 flex flex-wrap items-center gap-3">
            {current.sessions.length === 0 && (
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/70 ring-1 ring-white/20">
                Deine Strategie handelt {symbol} nicht – nur der Kurs wird angezeigt
              </span>
            )}
            {current.sessions.map((s) => (
              <span key={s.session} className="flex items-center gap-2">
                <span className="text-sm font-medium">{s.session}{s.date && <span className="text-white/50"> · {new Date(s.date).toLocaleDateString("de-DE")}</span>}</span>
                <span className={`rounded-full px-3 py-1 text-xs ring-1 ${STATUS_STYLE[s.status] ?? "bg-white/10 text-white/80 ring-white/20"}`}>
                  {humanizeFeatures(s.status_text)}
                </span>
                {s.trade && (
                  <span className={`text-sm font-semibold ${s.trade.r >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                    {s.trade.r >= 0 ? "+" : ""}{s.trade.r.toFixed(2)} R
                  </span>
                )}
              </span>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_220px]">
            <LiveChart
              // neuer Markt/Tag/Zeitraum/Kerzengröße → Zoom-Ausschnitt zurücksetzen
              key={`${symbol}-${mode}-${replayDate}-${range}-${timeframe}`}
              candles={current.candles}
              sessions={current.sessions}
              symbol={symbol}
              timezone={current.timezone}
              range={range}
              timeframe={timeframe}
              layers={layers}
              opens={current.opens}
              signals={current.signals}
              instrument={current.instrument}
              modules={Object.fromEntries(
                (strategies?.find((st) => st.id === strategyId)?.spec.sessions ?? []).map((se) => [se.name, se.module]),
              )}
            />
            <LayerPanel layers={layers} onChange={setLayers} />
          </div>

          {current.generated_at && (
            <p className="mt-2 text-right text-[11px] text-white/50">Stand {new Date(current.generated_at).toLocaleTimeString("de-DE")}</p>
          )}
        </div>
      )}
    </section>
  );
}
