"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import LiveChart, { type ChartRange, type ChartTimeframe, type LiveCandle, type LiveSession } from "@/app/components/live/LiveChart";
import type { StoredStrategy } from "@/app/components/strategies/types";

type LiveResponse = {
  generated_at: string;
  source: string;
  symbol: string;
  symbols: string[];
  timezone: string;
  candles: LiveCandle[];
  sessions: LiveSession[];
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

// Pro Zeitraum die passende Kerzengröße fürs Daytrading:
// Sitzung/1 Tag → 5m (dieselbe Kerzengröße, auf der die Strategie ihre Signale bildet),
// 3 Tage → 15m (Kontext ohne Kerzen-Gewusel), alle Tage → 1h (Überblick über die Woche)
const RANGES: { value: ChartRange; label: string; title: string; timeframe: ChartTimeframe }[] = [
  { value: "session", label: "Sitzung", title: "Zeitfenster deiner Strategie heute (Spanne bis nach flat)", timeframe: 5 },
  { value: "1d", label: "1 Tag", title: "Letzte 24 Stunden", timeframe: 5 },
  { value: "3d", label: "3 Tage", title: "Letzte 72 Stunden", timeframe: 15 },
  { value: "all", label: "Alle", title: "Alle verfügbaren Kerzen (~5 Handelstage)", timeframe: 60 },
];
const TIMEFRAMES: { value: ChartTimeframe; label: string }[] = [
  { value: 5, label: "5m" },
  { value: 15, label: "15m" },
  { value: 60, label: "1h" },
];

const toggle = (active: boolean) =>
  `rounded-md px-3 py-1 text-sm transition ${active ? "bg-white/15 font-medium text-white" : "text-white/60 hover:text-white"}`;

// Live-Ansicht auf dem Dashboard: Kurs-Chart je Markt + was die gewählte Strategie heute macht
export default function LivePanel() {
  const [strategies, setStrategies] = useState<StoredStrategy[] | null>(null);
  const [strategyId, setStrategyId] = useState("");
  const [symbols, setSymbols] = useState<string[]>(["GBPUSD", "USDJPY"]);
  const [symbol, setSymbol] = useState("GBPUSD");
  const [range, setRange] = useState<ChartRange>("session");
  const [timeframe, setTimeframe] = useState<ChartTimeframe>(5);
  const [live, setLive] = useState<LiveResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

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

  // Laden bei Strategie-/Markt-Wechsel und danach jede Minute
  useEffect(() => {
    if (!strategyId) return;
    let cancelled = false;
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
  }, [strategyId, symbol, reloadKey]);

  const current = live?.symbol === symbol ? live : null;

  return (
    <section className="mt-5 rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur-xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            Live-Markt
          </h2>
          <p className="mt-1 text-xs text-white/50">
            5-Minuten-Kerzen der letzten Tage, aktualisiert jede Minute · Yahoo Finance (ggf. leicht verzögert) · nur Anzeige, keine Orders
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Markt */}
          <div className="flex gap-1 rounded-lg bg-white/5 p-1 ring-1 ring-white/10">
            {symbols.map((sym) => (
              <button key={sym} onClick={() => setSymbol(sym)} className={toggle(sym === symbol)}>{sym}</button>
            ))}
          </div>
          {/* Zeitraum */}
          <div className="flex gap-1 rounded-lg bg-white/5 p-1 ring-1 ring-white/10" title="Zeitraum">
            {RANGES.map((r) => (
              <button key={r.value} onClick={() => { setRange(r.value); setTimeframe(r.timeframe); }} className={toggle(range === r.value)} title={r.title}>{r.label}</button>
            ))}
          </div>
          {/* Kerzengröße */}
          <div className="flex gap-1 rounded-lg bg-white/5 p-1 ring-1 ring-white/10" title="Kerzengröße">
            {TIMEFRAMES.map((t) => (
              <button key={t.value} onClick={() => setTimeframe(t.value)} className={toggle(timeframe === t.value)}>{t.label}</button>
            ))}
          </div>
          {strategies && strategies.length > 0 && (
            <select
              value={strategyId}
              onChange={(e) => setStrategyId(e.target.value)}
              className="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm text-white [color-scheme:dark]"
              title="Strategie, deren Linien eingezeichnet werden"
            >
              {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-sm ring-1 ring-white/15 transition hover:bg-white/15"
            title="Jetzt aktualisieren"
          >
            ↻
          </button>
        </div>
      </div>

      {strategies?.length === 0 && (
        <p className="mt-6 text-sm text-white/60">
          <Link href="/strategies" className="underline hover:text-white">Lege zuerst eine Strategie an →</Link>
        </p>
      )}
      {failed && <p className="mt-6 text-sm text-red-200">Live-Daten konnten nicht geladen werden. Läuft das Backend?</p>}
      {strategies && strategies.length > 0 && !current && !failed && (
        <p className="mt-6 animate-pulse text-sm text-white/50">Lade {symbol} …</p>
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
                  {s.status_text}
                </span>
                {s.trade && (
                  <span className={`text-sm font-semibold ${s.trade.r >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                    {s.trade.r >= 0 ? "+" : ""}{s.trade.r.toFixed(2)} R
                  </span>
                )}
              </span>
            ))}
          </div>

          <LiveChart candles={current.candles} sessions={current.sessions} symbol={symbol} timezone={current.timezone} range={range} timeframe={timeframe} />

          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-white/50">
            <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-fuchsia-400/40 align-middle" />Referenz-Spanne</span>
            <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-white/15 align-middle" />Einstiegsfenster</span>
            <span><span className="mr-1 inline-block h-0.5 w-3 bg-amber-400 align-middle" />flat</span>
            <span>● Einstieg · ■ Ausstieg</span>
            <span className="ml-auto">Stand {new Date(current.generated_at).toLocaleTimeString("de-DE")}</span>
          </div>
        </div>
      )}
    </section>
  );
}
