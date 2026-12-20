"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type Account = {
  balance: number;
  equity: number;
  free_margin: number;
  currency: string;
  environment: string;
};

type Price = {
  symbol: string;
  bid: number;
  ask: number;
  spread: number;
};

type Position = {
  position_id: number;
  symbol: string;
  direction: "long" | "short";
  volume: number;
  entry_price: number;
  unrealized_pl: number;
  stop_loss: number | null;
  take_profit: number | null;
  swap: number;
  commission: number;
};

type Signal = {
  session: string;
  symbol: string;
  status: string;
  reason: string;
  direction?: "long" | "short";
  entry_price?: number;
  stop?: number;
  target?: number;
  range_high?: number;
  range_low?: number;
  r?: number;
};

function fmt(n: number, decimals = 2) {
  return n.toLocaleString("de-DE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: "green" | "red" | "neutral";
}) {
  const colors = {
    green: "text-emerald-400",
    red: "text-red-400",
    neutral: "text-white",
  };
  return (
    <div className="rounded-xl bg-white/5 p-4 ring-1 ring-white/10">
      <p className="text-xs text-white/50 uppercase tracking-wider">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${colors[accent ?? "neutral"]}`}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-white/40">{sub}</p>}
    </div>
  );
}

export default function TradingDashboard() {
  const [account, setAccount] = useState<Account | null>(null);
  const [prices, setPrices] = useState<Price[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const SYMBOLS = ["GBPJPY", "XAUUSD"];

  const fetchAll = useCallback(async () => {
    try {
      setError(null);

      const [accRes, posRes, ...priceResults] = await Promise.allSettled([
        apiFetch("/trading/account"),
        apiFetch("/trading/positions"),
        ...SYMBOLS.map((s) => apiFetch(`/trading/price/${s}`)),
      ]);

      let hasAnyData = false;

      if (accRes.status === "fulfilled" && accRes.value.ok) {
        setAccount(await accRes.value.json());
        hasAnyData = true;
      }

      if (posRes.status === "fulfilled" && posRes.value.ok) {
        setPositions(await posRes.value.json());
      }

      const fetchedPrices: Price[] = [];
      for (const res of priceResults) {
        if (res.status === "fulfilled" && res.value.ok) {
          fetchedPrices.push(await res.value.json());
          hasAnyData = true;
        }
      }
      setPrices(fetchedPrices);

      if (!hasAnyData) {
        setError("Keine Daten verfügbar – Markt geschlossen (Wochenende)?");
      }

      try {
        const sigRes = await apiFetch("/signals/scan");
        if (sigRes.ok) setSignals(await sigRes.json());
      } catch { /* Signal-Scan optional */ }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Verbindung fehlgeschlagen");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const interval = setInterval(fetchAll, 10_000);
    return () => clearInterval(interval);
  }, [fetchAll]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-red-500/10 p-6 text-center ring-1 ring-red-500/30">
        <p className="text-red-400 font-medium">Broker-Verbindung fehlgeschlagen</p>
        <p className="mt-1 text-sm text-white/50">{error}</p>
        <button
          onClick={() => { setLoading(true); fetchAll(); }}
          className="mt-4 rounded-lg bg-white/10 px-4 py-2 text-sm hover:bg-white/20 transition"
        >
          Erneut versuchen
        </button>
      </div>
    );
  }

  const plTotal = positions.reduce((s, p) => s + p.unrealized_pl, 0);

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Trading Dashboard</h1>
          <p className="mt-1 text-sm text-white/50">
            Live-Daten von {account?.environment?.toUpperCase() ?? "Broker"} · Aktualisiert alle 10s
          </p>
        </div>
        <button
          onClick={() => { setLoading(true); fetchAll(); }}
          className="rounded-lg bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20 transition"
        >
          ↻ Refresh
        </button>
      </div>

      {/* Account Stats */}
      {account && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard
            label="Balance"
            value={`$${fmt(account.balance)}`}
          />
          <StatCard
            label="Equity"
            value={`$${fmt(account.equity)}`}
            accent={account.equity >= account.balance ? "green" : "red"}
          />
          <StatCard
            label="Freie Margin"
            value={`$${fmt(account.free_margin)}`}
          />
          <StatCard
            label="Offener P&L"
            value={`${plTotal >= 0 ? "+" : ""}$${fmt(plTotal)}`}
            accent={plTotal >= 0 ? "green" : plTotal < 0 ? "red" : "neutral"}
          />
        </div>
      )}

      {/* Live Prices */}
      <section>
        <h2 className="mb-3 text-lg font-semibold">Live-Preise</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {prices.map((p) => (
            <div
              key={p.symbol}
              className="flex items-center justify-between rounded-xl bg-white/5 p-4 ring-1 ring-white/10"
            >
              <div>
                <p className="text-lg font-semibold">{p.symbol}</p>
                <p className="text-xs text-white/40">
                  Spread: {p.symbol === "XAUUSD" ? fmt(p.spread, 2) : fmt(p.spread, 3)}
                </p>
              </div>
              <div className="text-right">
                <div className="flex gap-4">
                  <div>
                    <p className="text-xs text-white/40">Bid</p>
                    <p className="text-lg font-mono text-red-400">
                      {p.symbol === "XAUUSD" ? fmt(p.bid, 2) : fmt(p.bid, 3)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-white/40">Ask</p>
                    <p className="text-lg font-mono text-emerald-400">
                      {p.symbol === "XAUUSD" ? fmt(p.ask, 2) : fmt(p.ask, 3)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ))}
          {prices.length === 0 && (
            <p className="text-sm text-white/40 col-span-2">Keine Preise verfügbar (Markt geschlossen?)</p>
          )}
        </div>
      </section>

      {/* Signals */}
      {signals.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Signale (heute)</h2>
          <div className="space-y-3">
            {signals.map((sig) => {
              const statusColors: Record<string, string> = {
                traded: "ring-emerald-500/30 bg-emerald-500/5",
                open: "ring-yellow-500/30 bg-yellow-500/5",
                waiting: "ring-white/10 bg-white/5",
                no_breakout: "ring-white/10 bg-white/5",
                filtered: "ring-orange-500/20 bg-orange-500/5",
                stop_too_wide: "ring-orange-500/20 bg-orange-500/5",
                error: "ring-red-500/20 bg-red-500/5",
              };
              const statusLabels: Record<string, string> = {
                traded: "Gehandelt",
                open: "Trade läuft",
                waiting: "Wartet",
                no_breakout: "Kein Signal",
                filtered: "Gefiltert",
                stop_too_wide: "Stop zu weit",
                error: "Fehler",
              };
              return (
                <div
                  key={`${sig.session}-${sig.symbol}`}
                  className={`rounded-xl p-4 ring-1 ${statusColors[sig.status] ?? "ring-white/10 bg-white/5"}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">{sig.symbol}</span>
                      <span className="text-sm text-white/50">{sig.session}</span>
                      {sig.direction && (
                        <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                          sig.direction === "long"
                            ? "bg-emerald-500/20 text-emerald-400"
                            : "bg-red-500/20 text-red-400"
                        }`}>
                          {sig.direction.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <span className={`text-sm font-medium ${
                      sig.status === "traded" ? "text-emerald-400"
                        : sig.status === "open" ? "text-yellow-400"
                        : sig.status === "error" ? "text-red-400"
                        : "text-white/50"
                    }`}>
                      {statusLabels[sig.status] ?? sig.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-white/60">{sig.reason}</p>
                  {sig.entry_price != null && (
                    <div className="mt-2 flex gap-4 text-xs text-white/50">
                      <span>Entry: <span className="font-mono text-white/70">{sig.entry_price}</span></span>
                      {sig.stop != null && (
                        <span>Stop: <span className="font-mono text-red-400/70">{sig.stop}</span></span>
                      )}
                      {sig.target != null && (
                        <span>Target: <span className="font-mono text-emerald-400/70">{sig.target}</span></span>
                      )}
                      {sig.r != null && (
                        <span className={`font-medium ${sig.r >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                          {sig.r >= 0 ? "+" : ""}{sig.r} R
                        </span>
                      )}
                    </div>
                  )}
                  {sig.range_high != null && sig.range_low != null && !sig.entry_price && (
                    <div className="mt-2 flex gap-4 text-xs text-white/40">
                      <span>Range: {sig.range_low} – {sig.range_high}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Open Positions */}
      <section>
        <h2 className="mb-3 text-lg font-semibold">Offene Positionen</h2>
        {positions.length === 0 ? (
          <div className="rounded-xl bg-white/5 p-8 text-center ring-1 ring-white/10">
            <p className="text-white/40">Keine offenen Positionen</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl ring-1 ring-white/10">
            <table className="w-full text-sm">
              <thead className="bg-white/5 text-left text-xs text-white/50 uppercase">
                <tr>
                  <th className="px-4 py-3">Symbol</th>
                  <th className="px-4 py-3">Richtung</th>
                  <th className="px-4 py-3">Entry</th>
                  <th className="px-4 py-3">SL</th>
                  <th className="px-4 py-3">TP</th>
                  <th className="px-4 py-3 text-right">P&L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {positions.map((pos) => (
                  <tr key={pos.position_id} className="hover:bg-white/5">
                    <td className="px-4 py-3 font-medium">{pos.symbol}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                          pos.direction === "long"
                            ? "bg-emerald-500/20 text-emerald-400"
                            : "bg-red-500/20 text-red-400"
                        }`}
                      >
                        {pos.direction.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-white/70">
                      {pos.entry_price ?? "–"}
                    </td>
                    <td className="px-4 py-3 font-mono text-red-400/70">
                      {pos.stop_loss ?? "–"}
                    </td>
                    <td className="px-4 py-3 font-mono text-emerald-400/70">
                      {pos.take_profit ?? "–"}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-medium ${
                        pos.unrealized_pl >= 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {pos.unrealized_pl >= 0 ? "+" : ""}${fmt(pos.unrealized_pl)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
