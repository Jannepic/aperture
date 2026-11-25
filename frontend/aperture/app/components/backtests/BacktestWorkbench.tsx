"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { useActiveStrategy } from "@/lib/useActiveStrategy";
import BasisCard from "@/app/components/backtests/BasisCard";
import EquityChart from "@/app/components/backtests/EquityChart";
import InsightsCard from "@/app/components/backtests/InsightsCard";
import SignificanceCard from "@/app/components/backtests/SignificanceCard";
import type { BacktestRun, ChallengePreset } from "@/app/components/backtests/types";
import type { StoredStrategy, StrategySpec } from "@/app/components/strategies/types";

const YEARS = Array.from({ length: 26 }, (_, i) => 2000 + i);
const CHALLENGES: { value: ChallengePreset | ""; label: string }[] = [
  { value: "ftmo_2step", label: "FTMO 2-Step" },
  { value: "ftmo_1step", label: "FTMO 1-Step" },
  { value: "", label: "Ohne Prop-Firm" },
];
const SKIP_LABELS: Record<string, string> = {
  no_breakout: "Kein Ausbruch",
  range_too_wide: "Spanne zu breit",
  range_too_narrow: "Spanne zu schmal",
  filtered: "Filter",
  stop_too_wide: "Stop zu weit",
};
const EXIT_LABELS: Record<string, string> = { stop: "Stop", target: "Ziel", breakeven: "Einstand", time: "Zeit" };

const input =
  "w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-sm text-white [color-scheme:dark] focus:border-fuchsia-300/60 focus:outline-none";
const card = "rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl";

const usd = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 0 }) + " $";
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
const r = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("de-DE", { maximumFractionDigits: 2 })} R`;

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await apiFetch(path);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-emerald-300" : tone === "bad" ? "text-red-300" : "text-white";
  return (
    <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
      <p className="text-xs text-white/55">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight ${color}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-white/40">{hint}</p>}
    </div>
  );
}

interface InstrumentInfo {
  symbol: string;
  label: string;
  available: boolean;
  years: [number, number] | null;
}

export default function BacktestWorkbench() {
  const active = useActiveStrategy();
  const [strategies, setStrategies] = useState<StoredStrategy[]>([]);
  const [runs, setRuns] = useState<BacktestRun[]>([]);
  const [strategyId, setStrategyId] = useState("");
  const [fromYear, setFromYear] = useState(2016);
  const [toYear, setToYear] = useState(2025);
  const [balance, setBalance] = useState(100_000);
  const [costPips, setCostPips] = useState<number | null>(null);
  const [challenge, setChallenge] = useState<ChallengePreset | "">("ftmo_2step");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<BacktestRun | null>(null);
  const [curve, setCurve] = useState<"usd" | "r">("usd");
  const [missingData, setMissingData] = useState<InstrumentInfo[]>([]);

  useEffect(() => {
    getJson<InstrumentInfo[]>("/instruments").then((instruments) => {
      if (instruments) setMissingData(instruments.filter((i) => !i.available));
    });
  }, []);

  useEffect(() => {
    if (active.status !== "ok") return;
    const s = active.data.strategies;
    setStrategies([{ id: s.id, name: s.name, spec: s.spec as StrategySpec, created_at: s.created_at, source_text: null }]);
    setStrategyId(s.id);
    setBalance(active.data.account_size);
  }, [active.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!strategyId) return;
    getJson<BacktestRun[]>(`/backtests?strategy_id=${strategyId}`).then((b) => {
      if (b) setRuns(b);
    });
  }, [strategyId]);

  async function startBacktest() {
    setRunning(true);
    setError(null);
    try {
      const years = YEARS.filter((y) => y >= fromYear && y <= toYear);
      const res = await apiFetch("/backtests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategy_id: strategyId,
          years,
          start_balance: balance,
          cost_pips: costPips,
          challenge: challenge || null,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(typeof body?.detail === "string" ? body.detail : `Fehler ${res.status} – siehe Backend-Terminal`);
        return;
      }
      const saved: BacktestRun = await res.json();
      setRun(saved);
      setRuns((prev) => [saved, ...prev]);
    } catch {
      setError("Backend nicht erreichbar.");
    } finally {
      setRunning(false);
    }
  }

  async function openRun(id: string) {
    setError(null);
    const full = await getJson<BacktestRun>(`/backtests/${id}`);
    if (full) setRun(full);
    else setError("Lauf konnte nicht geladen werden.");
  }

  const strategyName = (id: string) => strategies.find((s) => s.id === id)?.name ?? "Strategie";

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Backtest</h1>
      <p className="mt-2 max-w-2xl text-white/60">
        Teste deine aktive Strategie auf historischen Kursdaten – mit deinen Risiko-Limits und optional gegen die
        Regeln einer Prop-Firm-Challenge.
      </p>

      {missingData.length > 0 && (
        <div className="mt-6 rounded-2xl border border-amber-300/20 bg-amber-500/10 px-5 py-4 text-sm text-amber-100">
          <p className="font-medium">Kursdaten fehlen für: {missingData.map((i) => i.label).join(", ")}</p>
          <p className="mt-1 text-amber-100/70">
            Backtest für diese Märkte nicht verfügbar. Bitte M1-Daten von{" "}
            <a href="https://www.histdata.com/download-free-forex-data/" target="_blank" rel="noreferrer" className="underline hover:text-white">
              histdata.com
            </a>{" "}
            herunterladen und in <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">backend/data/HistData/&lt;SYMBOL&gt;/</code> ablegen.
          </p>
        </div>
      )}

      {active.status === "loading" && <p className="mt-10 text-white/40">Lade aktive Strategie …</p>}
      {active.status === "none" && (
        <div className={`mt-10 ${card}`}>
          <p className="text-white/70">Keine aktive Strategie.</p>
          <p className="mt-1 text-sm text-white/50">Aktiviere zuerst eine Strategie im Dashboard.</p>
          <Link href="/" className="mt-4 inline-block rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)]">
            Zum Dashboard →
          </Link>
        </div>
      )}
      {active.status === "ok" && <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          {/* Einstellungen */}
          <section className="rounded-2xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/15 to-violet-600/10 p-6 backdrop-blur-xl">
            <p className="mb-4 text-sm text-white/70">
              Aktive Strategie: <span className="font-medium text-white">{active.data.strategies.name}</span>
            </p>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-white/70">Von</span>
                    <select className={input} value={fromYear} onChange={(e) => setFromYear(Number(e.target.value))}>
                      {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-white/70">Bis</span>
                    <select className={input} value={toYear} onChange={(e) => setToYear(Number(e.target.value))}>
                      {YEARS.filter((y) => y >= fromYear).map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-white/70">Challenge</span>
                    <select className={input} value={challenge} onChange={(e) => setChallenge(e.target.value as ChallengePreset | "")}>
                      {CHALLENGES.map((c) => <option key={c.label} value={c.value}>{c.label}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-white/70">Startkapital ($)</span>
                    <input type="number" className={input} value={balance} onChange={(e) => setBalance(Number(e.target.value))} />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-white/70">Kosten pro Trade (Pips)</span>
                    <input
                      type="number"
                      step="0.1"
                      className={input}
                      value={costPips ?? ""}
                      placeholder="Standard je Markt"
                      onChange={(e) => setCostPips(e.target.value === "" ? null : Number(e.target.value))}
                    />
                  </label>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-4">
                  <button
                    onClick={startBacktest}
                    disabled={running || !strategyId}
                    className="rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)] disabled:translate-y-0 disabled:opacity-60"
                  >
                    {running ? "Rechne …" : "Backtest starten"}
                  </button>
                  {running && (
                    <span className="animate-pulse text-xs text-fuchsia-100/80">
                      Beim ersten Lauf werden die Kursdaten geladen – ca. 10–20 Sekunden.
                    </span>
                  )}
                </div>
          </section>

          {error && (
            <div className="rounded-2xl border border-red-300/30 bg-red-500/15 px-5 py-4 text-sm text-red-100">{error}</div>
          )}

          {run && (
            <RunResult
              run={run}
              name={strategyName(run.strategy_id)}
              spec={strategies.find((s) => s.id === run.strategy_id)?.spec}
              curve={curve}
              setCurve={setCurve}
            />
          )}
        </div>

        {/* Frühere Läufe */}
        <aside className="h-fit rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-xl lg:sticky lg:top-6">
          <h2 className="font-semibold">Frühere Läufe</h2>
          {runs.length === 0 && <p className="mt-4 text-sm text-white/50">Noch keine.</p>}
          <ul className="mt-4 space-y-2">
            {runs.map((b) => (
              <li key={b.id}>
                <button
                  onClick={() => openRun(b.id)}
                  className={`w-full rounded-xl px-4 py-3 text-left ring-1 transition hover:bg-white/10 ${
                    run?.id === b.id ? "bg-white/10 ring-fuchsia-300/40" : "bg-white/[0.04] ring-white/10"
                  }`}
                >
                  <p className="truncate text-sm font-medium">{strategyName(b.strategy_id)}</p>
                  <p className="mt-0.5 text-xs text-white/50">
                    {b.summary.period.from}–{b.summary.period.to} · {r(b.summary.backtest.total_r)} ·{" "}
                    {new Date(b.created_at).toLocaleDateString("de-DE")}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>}
    </div>
  );
}

function RunResult({
  run,
  name,
  spec,
  curve,
  setCurve,
}: {
  run: BacktestRun;
  name: string;
  spec?: StrategySpec;
  curve: "usd" | "r";
  setCurve: (c: "usd" | "r") => void;
}) {
  const { backtest: bt, risk, challenge } = run.summary;
  const details = run.result;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">{name}</h2>
        <p className="text-sm text-white/50">
          {run.summary.period.from}–{run.summary.period.to} · Startkapital {usd(risk.start_balance)} · Kosten{" "}
          {run.settings.cost_pips == null ? "Standard je Markt" : `${run.settings.cost_pips} Pip/Trade`}
        </p>
      </div>

      <BasisCard run={run} spec={spec} />

      {/* Strategie (in R) */}
      <section className={card}>
        <h3 className="mb-4 font-semibold">Strategie <span className="text-xs font-normal text-white/50">– Ergebnis der Regeln, in R</span></h3>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Trades" value={String(bt.n_trades)} />
          <Stat label="Trefferquote" value={`${Math.round(bt.win_rate * 100)} %`} />
          <Stat label="Ø pro Trade" value={r(bt.avg_r)} tone={bt.avg_r > 0 ? "good" : "bad"} />
          <Stat label="Summe" value={r(bt.total_r)} tone={bt.total_r > 0 ? "good" : "bad"} />
          <Stat label="Profit-Faktor" value={bt.profit_factor?.toFixed(2) ?? "–"} tone={(bt.profit_factor ?? 0) > 1 ? "good" : "bad"} />
          <Stat label="Max. Rückgang" value={`${bt.max_drawdown_r} R`} />
        </div>
        {Object.keys(bt.skip_reasons).length > 0 && (
          <p className="mt-4 text-xs text-white/50">
            Kein Trade an:{" "}
            {Object.entries(bt.skip_reasons).map(([k, v]) => `${SKIP_LABELS[k] ?? k} ${v}×`).join(" · ")}
          </p>
        )}
      </section>

      {/* Konto (Risk-Engine) */}
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Konto <span className="text-xs font-normal text-white/50">– mit deinen Risiko-Limits</span></h3>
          <div className="flex gap-1 rounded-lg bg-white/5 p-1 text-xs ring-1 ring-white/10">
            {(["usd", "r"] as const).map((c) => (
              <button
                key={c}
                onClick={() => setCurve(c)}
                className={`rounded-md px-2.5 py-1 ${curve === c ? "bg-white/15 text-white" : "text-white/60 hover:text-white"}`}
              >
                {c === "usd" ? "Kontostand $" : "Strategie R"}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Endstand" value={usd(risk.end_balance)} />
          <Stat label="Rendite" value={pct(risk.return_pct)} tone={risk.return_pct > 0 ? "good" : "bad"} />
          <Stat label="Max. Drawdown" value={`${risk.max_drawdown_pct.toLocaleString("de-DE")} %`} />
          <Stat
            label="Drawdown-Pause"
            value={risk.paused_on ? new Date(risk.paused_on).toLocaleDateString("de-DE") : "nie"}
            hint={risk.paused_on ? `danach ${risk.block_reasons.drawdown_pause ?? 0} Trades blockiert` : undefined}
            tone={risk.paused_on ? "bad" : "good"}
          />
        </div>
        <div className="mt-5">
          {details ? (
            curve === "usd" ? (
              <EquityChart
                points={details.equity_usd.map((p) => ({ date: p.date, value: p.balance }))}
                baseline={risk.start_balance}
                format={usd}
              />
            ) : (
              <EquityChart points={details.equity_r.map((p) => ({ date: p.date, value: p.r }))} baseline={0} format={r} />
            )
          ) : (
            <p className="py-10 text-center text-sm text-white/50">Details werden geladen …</p>
          )}
        </div>
      </section>

      {details && details.trades.length > 0 && <InsightsCard trades={details.trades} />}
      {details?.insights && <SignificanceCard insights={details.insights} />}

      {/* Challenge */}
      {challenge && (
        <section className={card}>
          <h3 className="mb-1 font-semibold">{challenge.phases.join(" → ")}</h3>
          <p className="mb-4 text-xs text-white/50">
            Jeden Monat eine neue Challenge gestartet – wie oft wäre sie bestanden worden?
          </p>
          <div className="grid gap-3 sm:grid-cols-5">
            <Stat label="Bestehensquote" value={`${Math.round(challenge.pass_rate * 100)} %`} tone={challenge.pass_rate > 0.5 ? "good" : "bad"} />
            <Stat label="Bestanden" value={String(challenge.n_passed)} />
            <Stat label="An Regeln gescheitert" value={String(challenge.n_failed)} />
            <Stat label="Eigene Pause" value={String(challenge.n_paused)} hint="eigene Drawdown-Grenze griff zuerst" />
            <Stat label="Offen" value={String(challenge.n_open)} hint="Datenende erreicht" />
          </div>
          {Object.keys(challenge.outcome_reasons).length > 0 && (
            <p className="mt-4 text-xs text-white/50">
              Gründe: {Object.entries(challenge.outcome_reasons).map(([k, v]) => `${k} ${v}×`).join(" · ")}
              {challenge.median_days_to_pass != null && ` · Median bis bestanden: ${challenge.median_days_to_pass} Tage`}
            </p>
          )}
        </section>
      )}

      {/* Trades */}
      {details && details.trades.length > 0 && (
        <section className={card}>
          <h3 className="mb-4 font-semibold">
            Trades <span className="text-xs font-normal text-white/50">– die letzten 100 von {details.trades.length} · Datum anklicken = Tag im Chart ansehen</span>
          </h3>
          <div className="max-h-96 overflow-auto rounded-xl ring-1 ring-white/10">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-[#2a0048] text-xs text-white/60">
                <tr>
                  {["Datum", "Richtung", "Einstieg", "Ausstieg", "Grund", "Stop", "Ergebnis", "$"].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {details.trades.slice(-100).reverse().map((t) => (
                  <tr key={`${t.date}-${t.entry_time}-${t.session}`} className="border-t border-white/5">
                    <td className="px-3 py-1.5">
                      <Link
                        href={`/?replay=${t.date}#chart`}
                        className="text-white/80 underline decoration-white/20 underline-offset-2 hover:text-fuchsia-200 hover:decoration-fuchsia-300"
                        title="Diesen Tag im Chart ansehen"
                      >
                        {new Date(t.date).toLocaleDateString("de-DE")}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5">{t.direction === "long" ? "▲ Long" : "▼ Short"}</td>
                    <td className="px-3 py-1.5 text-white/70">{t.entry_time}</td>
                    <td className="px-3 py-1.5 text-white/70">{t.exit_time}</td>
                    <td className="px-3 py-1.5 text-white/70">{EXIT_LABELS[t.exit_reason]}</td>
                    <td className="px-3 py-1.5 text-white/70">{t.stop_pips} P</td>
                    <td className={`px-3 py-1.5 font-medium ${t.r > 0 ? "text-emerald-300" : t.r < 0 ? "text-red-300" : "text-white/70"}`}>
                      {r(t.r)}
                    </td>
                    <td className="px-3 py-1.5 text-white/60">{t.pnl_usd != null ? usd(t.pnl_usd) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
