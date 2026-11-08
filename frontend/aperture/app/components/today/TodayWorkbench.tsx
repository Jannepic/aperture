"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useActiveStrategy } from "@/lib/useActiveStrategy";
import Link from "next/link";
import LiveChart, {
  DEFAULT_LAYERS,
  type LiveCandle,
  type LiveSession,
  type MarketOpen,
  type DaySignal,
  type Layers,
  type ChartRange,
  type ChartTimeframe,
  type ChartZones,
} from "@/app/components/live/LiveChart";

type Position = {
  account: number;
  risk_pct: number;
  risk_usd: number;
  lots: number;
  pip_value_usd: number;
  pnl_usd: number;
  pnl_pct: number;
};

type Trade = {
  direction: "long" | "short";
  entry_time: string;
  entry_price: number;
  stop: number;
  target: number;
  stop_pips: number;
  exit_time: string | null;
  exit_price: number | null;
  exit_reason: string | null;
  r: number;
};

type SessionData = {
  session: string;
  symbol: string;
  date: string;
  timezone: string;
  status: string;
  status_text: string;
  levels: Record<string, number>;
  trade: Trade | null;
  position: Position | null;
};

type Instrument = { symbol: string; label: string; pip: number; unit: string; digits: number; source: string };

type LiveData = {
  generated_at: string;
  symbol: string;
  sessions: SessionData[];
  instrument: Instrument;
  timezone: string;
  candles: LiveCandle[];
  opens: MarketOpen[];
  signals: DaySignal[];
  zones: ChartZones;
};

const STATUS_COLORS: Record<string, string> = {
  waiting_range: "bg-white/5 ring-white/10",
  range_building: "bg-amber-400/10 ring-amber-300/20",
  waiting_breakout: "bg-sky-400/10 ring-sky-300/20",
  open: "bg-emerald-400/15 ring-emerald-300/30",
  closed: "bg-white/5 ring-white/10",
  filtered: "bg-red-400/10 ring-red-300/20",
  no_breakout: "bg-white/5 ring-white/10",
  stop_too_wide: "bg-red-400/10 ring-red-300/20",
  no_data: "bg-white/5 ring-white/10",
  error: "bg-red-400/10 ring-red-300/20",
};

const STATUS_ICONS: Record<string, string> = {
  waiting_range: "⏳",
  range_building: "📊",
  waiting_breakout: "🎯",
  open: "🟢",
  closed: "✓",
  filtered: "🚫",
  no_breakout: "—",
  stop_too_wide: "⚠",
  no_data: "—",
  error: "⚠",
};

function fmt(v: number, digits: number) {
  return v.toFixed(digits).replace(".", ",");
}

function fmtUsd(v: number) {
  return `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString("de-DE")} $`;
}

function SessionCard({ s, digits }: { s: SessionData; digits: number }) {
  const colors = STATUS_COLORS[s.status] ?? "bg-white/5 ring-white/10";
  const icon = STATUS_ICONS[s.status] ?? "";
  const t = s.trade;
  const p = s.position;

  return (
    <div className={`rounded-2xl p-5 ring-1 ${colors}`}>
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">{s.session}</p>
          <p className="text-sm text-white/60">{s.symbol} · {s.date} · {s.timezone}</p>
        </div>
        <span className="shrink-0 text-2xl">{icon}</span>
      </div>

      {/* Status */}
      <p className="mt-3 text-sm text-white/80">{s.status_text}</p>

      {/* Levels */}
      {s.levels && Object.keys(s.levels).length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {s.levels.range_high != null && (
            <Level label="Spanne Hoch" value={fmt(s.levels.range_high, digits)} />
          )}
          {s.levels.range_low != null && (
            <Level label="Spanne Tief" value={fmt(s.levels.range_low, digits)} />
          )}
          {s.levels.width_pips != null && (
            <Level label="Breite" value={`${s.levels.width_pips} Pips`} />
          )}
          {s.levels.long_trigger != null && (
            <Level label="Long Trigger" value={fmt(s.levels.long_trigger, digits)} accent="emerald" />
          )}
          {s.levels.short_trigger != null && (
            <Level label="Short Trigger" value={fmt(s.levels.short_trigger, digits)} accent="red" />
          )}
        </div>
      )}

      {/* Trade + Position */}
      {t && (
        <div className="mt-4 rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
          <div className="flex items-center gap-2">
            <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${t.direction === "long" ? "bg-emerald-400/20 text-emerald-300" : "bg-red-400/20 text-red-300"}`}>
              {t.direction.toUpperCase()}
            </span>
            <span className="text-sm text-white/60">
              {t.entry_time.slice(11, 16)} Uhr
            </span>
            {t.exit_time && (
              <span className="text-sm text-white/60">
                → {t.exit_reason === "target" ? "Ziel" : t.exit_reason === "stop" ? "Stop" : t.exit_reason === "breakeven" ? "Einstand" : "Zeitausstieg"} {t.exit_time.slice(11, 16)}
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <TradeLevel label="Entry" value={fmt(t.entry_price, digits)} />
            <TradeLevel label="Stop-Loss" value={fmt(t.stop, digits)} accent="red" sub={`${t.stop_pips} Pips`} />
            <TradeLevel label="Take-Profit" value={fmt(t.target, digits)} accent="emerald" />
            <TradeLevel label="Ergebnis" value={`${t.r > 0 ? "+" : ""}${t.r.toFixed(2).replace(".", ",")} R`} accent={t.r >= 0 ? "emerald" : "red"} />
          </div>

          {/* Position-Rechner */}
          {p && (
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 sm:grid-cols-4">
              <TradeLevel label="Lotgröße" value={p.lots.toFixed(2)} />
              <TradeLevel label="Risiko" value={`${fmtUsd(p.risk_usd)}`} sub={`${p.risk_pct} % vom Konto`} />
              <TradeLevel label="Pip-Wert" value={`${p.pip_value_usd} $/Pip/Lot`} />
              <TradeLevel label="PnL" value={fmtUsd(p.pnl_usd)} accent={p.pnl_usd >= 0 ? "emerald" : "red"} sub={`${p.pnl_pct > 0 ? "+" : ""}${p.pnl_pct.toFixed(3).replace(".", ",")} %`} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Level({ label, value, accent }: { label: string; value: string; accent?: string }) {
  const color = accent === "emerald" ? "text-emerald-300" : accent === "red" ? "text-red-300" : "text-white";
  return (
    <div className="rounded-lg bg-white/[0.03] px-3 py-2">
      <p className="text-[10px] uppercase tracking-wider text-white/50">{label}</p>
      <p className={`text-sm font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

function TradeLevel({ label, value, accent, sub }: { label: string; value: string; accent?: string; sub?: string }) {
  const color = accent === "emerald" ? "text-emerald-300" : accent === "red" ? "text-red-300" : "text-white";
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-white/50">{label}</p>
      <p className={`text-base font-bold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-white/40">{sub}</p>}
    </div>
  );
}

export default function TodayWorkbench() {
  const active = useActiveStrategy();
  const [data, setData] = useState<LiveData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState(100_000);
  const [riskPct, setRiskPct] = useState(0.5);
  const [lastUpdate, setLastUpdate] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<ChartRange>("session");
  const [chartTf, setChartTf] = useState<ChartTimeframe>(1);
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);

  const load = useCallback(async () => {
    if (active.status !== "ok") return;
    setLoading(true);
    setError(null);
    try {
      const sid = active.data.strategy_id;
      const symbol = (active.data.strategies.spec as { sessions?: { symbol?: string }[] })?.sessions?.[0]?.symbol;
      const r = await apiFetch(`/live/${sid}?symbol=${symbol ?? ""}&account=${account}&risk_pct=${riskPct}`);
      if (!r.ok) throw new Error(await r.text());
      const json = await r.json();
      setData(json);
      setLastUpdate(new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fehler beim Laden");
    } finally {
      setLoading(false);
    }
  }, [active, account, riskPct]);

  useEffect(() => {
    load();
    const iv = setInterval(load, 60_000);
    return () => clearInterval(iv);
  }, [load]);

  if (active.status === "loading") {
    return <p className="text-white/50">Lade aktive Strategie ...</p>;
  }
  if (active.status === "none") {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
        <p className="text-xl font-semibold">Keine aktive Strategie</p>
        <p className="mt-2 text-white/60">Aktiviere eine Strategie im Dashboard, der Suche oder der Evolution.</p>
        <Link href="/" className="mt-4 inline-block rounded-lg bg-white/10 px-4 py-2 text-sm hover:bg-white/15">
          Zum Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-fuchsia-300/80">Heute handeln</p>
        <h1 className="mt-1 text-2xl font-bold">
          {active.data.strategies.name}
        </h1>
        <p className="mt-1 text-sm text-white/50">
          Live-Daten von Yahoo Finance · aktualisiert alle 60 s
          {lastUpdate && <> · zuletzt {lastUpdate}</>}
        </p>
      </div>

      {/* Konto-Einstellungen */}
      <div className="flex flex-wrap items-end gap-4 rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
        <div>
          <label className="text-[10px] uppercase tracking-wider text-white/50">Kontogröße ($)</label>
          <input
            type="number"
            value={account}
            onChange={(e) => setAccount(Number(e.target.value) || 100_000)}
            className="mt-1 block w-32 rounded-lg bg-white/10 px-3 py-1.5 text-sm tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-fuchsia-400/50"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase tracking-wider text-white/50">Risiko pro Trade (%)</label>
          <input
            type="number"
            step="0.1"
            value={riskPct}
            onChange={(e) => setRiskPct(Number(e.target.value) || 0.5)}
            className="mt-1 block w-24 rounded-lg bg-white/10 px-3 py-1.5 text-sm tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-fuchsia-400/50"
          />
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="rounded-lg bg-fuchsia-500/20 px-4 py-1.5 text-sm font-medium text-fuchsia-200 ring-1 ring-fuchsia-400/30 transition hover:bg-fuchsia-500/30 disabled:opacity-50"
        >
          {loading ? "Lädt ..." : "Aktualisieren"}
        </button>
      </div>

      {/* Fehler */}
      {error && (
        <div className="rounded-xl bg-red-400/10 p-4 text-sm text-red-200 ring-1 ring-red-300/20">
          {error}
        </div>
      )}

      {/* Sessions */}
      {data?.sessions.map((s) => (
        <SessionCard key={s.session} s={s} digits={data.instrument.digits} />
      ))}

      {/* Live-Chart */}
      {data && data.candles.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-white/50">Chart</p>
            <div className="flex gap-1 rounded-lg bg-white/5 p-0.5">
              {(["session", "1d", "3d", "all"] as ChartRange[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setChartRange(r)}
                  className={`rounded-md px-2 py-0.5 text-xs transition ${chartRange === r ? "bg-white/15 text-white" : "text-white/50 hover:text-white"}`}
                >
                  {r === "session" ? "Sitzung" : r === "all" ? "Alle" : r}
                </button>
              ))}
            </div>
            <div className="flex gap-1 rounded-lg bg-white/5 p-0.5">
              {([1, 5, 15, 60] as ChartTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  onClick={() => setChartTf(tf)}
                  className={`rounded-md px-2 py-0.5 text-xs transition ${chartTf === tf ? "bg-white/15 text-white" : "text-white/50 hover:text-white"}`}
                >
                  {tf < 60 ? `${tf}m` : "1h"}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto rounded-2xl bg-white/[0.02] ring-1 ring-white/10">
            <LiveChart
              candles={data.candles}
              sessions={data.sessions as LiveSession[]}
              symbol={data.symbol}
              timezone={data.timezone}
              range={chartRange}
              timeframe={chartTf}
              layers={layers}
              opens={data.opens}
              signals={data.signals}
              instrument={data.instrument}
              chartZones={data.zones}
            />
          </div>
        </div>
      )}

      {/* Disclaimer */}
      <p className="text-[10px] text-white/30">
        Keine Finanzberatung. Historische Ergebnisse garantieren keine zukünftigen Gewinne.
        Nur für Demo-/Trial-Konten im Rahmen des Capstone-Projekts.
      </p>
    </div>
  );
}
