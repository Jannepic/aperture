"use client";

import { useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import EquityChart from "@/app/components/backtests/EquityChart";
import { MAPPING_FIELDS, type Level, type SignalReport, type SignalResponse } from "@/app/components/signals/types";

const card = "rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl";
const input =
  "w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-sm text-white [color-scheme:dark] focus:border-fuchsia-300/60 focus:outline-none";

const money = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 0 });
const num = (v: number | null | undefined, d = 2) => (v == null ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: d }));
const signed = (v: number) => `${v > 0 ? "+" : ""}${money(v)}`;

const LEVEL: Record<Level, { ring: string; bg: string; text: string; dot: string; label: string }> = {
  green: { ring: "ring-emerald-300/40", bg: "bg-emerald-400/10", text: "text-emerald-200", dot: "bg-emerald-400", label: "Überzeugend" },
  amber: { ring: "ring-amber-300/40", bg: "bg-amber-400/10", text: "text-amber-100", dot: "bg-amber-400", label: "Vorsicht" },
  red: { ring: "ring-red-300/40", bg: "bg-red-400/10", text: "text-red-200", dot: "bg-red-400", label: "Finger weg" },
};

// Ampel mit leuchtender aktiver Lampe
function TrafficLight({ level }: { level: Level }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-black/40 p-3 ring-1 ring-white/10">
      {(["red", "amber", "green"] as Level[]).map((l) => {
        const on = l === level;
        return (
          <span key={l} className="relative block h-9 w-9">
            {on && <span className={`absolute inset-0 animate-ping-slow rounded-full ${LEVEL[l].dot} opacity-50`} />}
            <span className={`relative block h-9 w-9 rounded-full ${LEVEL[l].dot} ${on ? "opacity-100 shadow-[0_0_28px_6px] shadow-current" : "opacity-15"}`} style={{ color: on ? undefined : "transparent" }} />
          </span>
        );
      })}
    </div>
  );
}

function Tile({ label, value, hint, tone, delay = 0 }: { label: string; value: string; hint?: string; tone?: "good" | "bad"; delay?: number }) {
  const color = tone === "good" ? "text-emerald-300" : tone === "bad" ? "text-red-300" : "text-white";
  return (
    <div className="animate-pop-in rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10" style={{ animationDelay: `${delay}ms` }}>
      <p className="text-xs text-white/55">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight ${color}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-white/40">{hint}</p>}
    </div>
  );
}

// Monte Carlo: Verteilung der möglichen Endergebnisse (gleiche Trades, zufällig neu gezogen)
function MonteCarlo({ r }: { r: SignalReport }) {
  const mc = r.monte_carlo;
  const max = Math.max(...mc.histogram, 1);
  const edges = mc.histogram_edges;
  const lo = edges[0], hi = edges[edges.length - 1];
  const pos = (v: number) => `${((v - lo) / (hi - lo || 1)) * 100}%`;
  return (
    <div>
      <div className="relative flex h-36 items-end gap-[2px]">
        {mc.histogram.map((count, i) => {
          const mid = (edges[i] + edges[i + 1]) / 2;
          return (
            <div
              key={i}
              className={`animate-fade-up flex-1 rounded-t-sm ${mid < 0 ? "bg-red-400/70" : "bg-emerald-400/70"}`}
              style={{ height: `${(count / max) * 100}%`, animationDelay: `${i * 18}ms` }}
              title={`${money(edges[i])} … ${money(edges[i + 1])}: ${count}×`}
            />
          );
        })}
        {lo < 0 && hi > 0 && <div className="absolute inset-y-0 w-px bg-white/50" style={{ left: pos(0) }} />}
        {[mc.final_p5, mc.final_median, mc.final_p95].map((v, i) => (
          <div key={i} className="absolute inset-y-0 border-l border-dashed border-amber-200/70" style={{ left: pos(v) }} />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-white/45">
        <span>{signed(lo)}</span>
        <span>Endergebnis (Summe aller Trades)</span>
        <span>{signed(hi)}</span>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <Tile label="Schlechte 5 %" value={signed(mc.final_p5)} tone={mc.final_p5 < 0 ? "bad" : "good"} />
        <Tile label="Typisch (Median)" value={signed(mc.final_median)} />
        <Tile label="Gute 5 %" value={signed(mc.final_p95)} />
        <Tile label="Chance auf Verlust" value={`${num(mc.loss_probability * 100, 0)} %`} tone={mc.loss_probability > 0.1 ? "bad" : "good"} />
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-white/45">
        2.000-mal wurden die Trades zufällig neu gezogen. So sieht man, wie unterschiedlich dasselbe System hätte ausgehen
        können. Rückgang mit denselben Trades in anderer Reihenfolge: typisch {num(mc.dd_median)} {mc.dd_unit}, in den
        schlechtesten 5 % {num(mc.dd_p95)} {mc.dd_unit} (tatsächlich: {r.max_dd_pct != null ? `${num(r.max_dd_pct)} %` : money(r.max_dd)}).
      </p>
    </div>
  );
}

export default function SignalWorkbench({ initial = null }: { initial?: SignalResponse | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [balance, setBalance] = useState<number | null>(10_000);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [columns, setColumns] = useState<string[]>([]);
  const [showMapping, setShowMapping] = useState(false);
  const [result, setResult] = useState<SignalResponse | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function load(file: File) {
    setFileName(file.name);
    setResult(null);
    setError(null);
    setMapping({});
    setColumns([]);
    const text = await file.text();
    setCsv(text);
    void check(text, {});
  }

  async function check(text = csv, map = mapping) {
    if (!text) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/signal-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv_text: text, start_balance: balance, mapping: Object.keys(map).length ? map : null }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const d = body?.detail;
        setError(typeof d === "string" ? d : d?.message ?? `Fehler ${res.status}`);
        if (d?.columns) {
          setColumns(d.columns);
          setMapping(d.mapping ?? {});
          setShowMapping(true);
        }
        setResult(null);
        return;
      }
      setResult(body);
      setColumns(body.columns);
      setMapping(body.mapping);
    } catch {
      setError("Backend nicht erreichbar");
    } finally {
      setLoading(false);
    }
  }

  const r = result?.report;
  const v = r ? LEVEL[r.verdict] : null;

  return (
    <div className="space-y-6">
      {/* Kopf + Upload */}
      <section className="relative overflow-hidden rounded-3xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/20 via-violet-600/10 to-indigo-700/10 p-7 backdrop-blur-xl">
        <div className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 animate-float rounded-full bg-violet-500/25 blur-3xl" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-fuchsia-200/80">Bevor du jemanden kopierst</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Copy-Check</h2>
          <p className="mt-2 max-w-3xl text-sm text-white/70">
            Lade die Trade-Historie eines Anbieters hoch (CSV-Export von Myfxbook, MQL5, cTrader, MetaTrader …). Aperture prüft,
            ob hinter den Zahlen Können steckt oder Glück – und ob ein gefährliches System wie Martingale oder Grid dahintersteckt.
            Die Datei wird nur ausgewertet, nicht gespeichert.
          </p>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_220px]">
            <button
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) void load(f);
              }}
              className={`group flex min-h-32 flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${dragging ? "scale-[1.01] border-fuchsia-300 bg-fuchsia-400/10" : "border-white/20 hover:border-fuchsia-300/60 hover:bg-white/[0.03]"}`}
            >
              <span className="text-3xl transition group-hover:-translate-y-1">📄</span>
              <span className="mt-2 text-sm font-medium">{fileName || "CSV hierher ziehen oder klicken"}</span>
              <span className="mt-1 text-[11px] text-white/45">
                {fileName ? (loading ? "wird geprüft …" : "andere Datei wählen") : "Spalten werden automatisch erkannt"}
              </span>
            </button>
            <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
            <div className="space-y-3">
              <label className="block text-xs text-white/60">
                Startkapital des Anbieters
                <input
                  type="number"
                  className={`${input} mt-1.5`}
                  value={balance ?? ""}
                  placeholder="unbekannt"
                  onChange={(e) => setBalance(e.target.value === "" ? null : Number(e.target.value))}
                />
                <span className="mt-1 block text-[10px] text-white/40">für Rendite und Rückgang in %</span>
              </label>
              <button
                onClick={() => check()}
                disabled={!csv || loading}
                className="w-full rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-500 px-4 py-2.5 text-sm font-semibold shadow-lg shadow-fuchsia-500/30 transition hover:scale-[1.02] disabled:scale-100 disabled:opacity-50"
              >
                {loading ? "Prüft …" : "Neu prüfen"}
              </button>
            </div>
          </div>
          {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
          {columns.length > 0 && (
            <button onClick={() => setShowMapping(!showMapping)} className="mt-3 text-xs text-fuchsia-200 underline hover:text-white">
              {showMapping ? "Spalten-Zuordnung ausblenden" : "Spalten-Zuordnung prüfen/ändern"}
            </button>
          )}
          {showMapping && columns.length > 0 && (
            <div className="animate-fade-up mt-3 grid gap-3 rounded-2xl bg-black/20 p-4 ring-1 ring-white/10 sm:grid-cols-3 lg:grid-cols-5">
              {MAPPING_FIELDS.map((f) => (
                <label key={f.key} className="text-[11px] text-white/60">
                  {f.label}{f.required && " *"}
                  <select
                    className={`${input} mt-1 py-1.5 text-xs`}
                    value={mapping[f.key] ?? ""}
                    onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || null })}
                  >
                    <option value="">–</option>
                    {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              ))}
              <button onClick={() => check()} className="self-end rounded-lg bg-white/10 px-3 py-2 text-xs ring-1 ring-white/15 hover:bg-white/15">
                Mit dieser Zuordnung prüfen
              </button>
            </div>
          )}
        </div>
      </section>

      {r && v && (
        <>
          {/* Urteil */}
          <section key={fileName + r.n} className={`animate-pop-in flex flex-wrap items-center gap-6 rounded-3xl p-6 ring-1 ${v.bg} ${v.ring}`}>
            <TrafficLight level={r.verdict} />
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${v.text}`}>Urteil</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight">{v.label}</p>
              <p className={`mt-1 text-sm ${v.text}`}>{r.verdict_text}</p>
              <p className="mt-2 text-xs text-white/50">
                {r.n} Trades · {new Date(r.first).toLocaleDateString("de-DE")} – {new Date(r.last).toLocaleDateString("de-DE")} ({num(r.months, 0)} Monate)
                {result.skipped > 0 && ` · ${result.skipped} Zeilen übersprungen`}
              </p>
            </div>
          </section>

          {/* Kennzahlen */}
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile delay={0} label="Ergebnis" value={signed(r.total)} hint={r.return_pct != null ? `${num(r.return_pct)} % aufs Startkapital` : undefined} tone={r.total > 0 ? "good" : "bad"} />
            <Tile delay={60} label="Können oder Glück? (t-Wert)" value={num(r.t_stat)} hint={r.luck_probability != null ? `Zufallschance ≈ ${num(r.luck_probability * 100, 1)} % · ab ~2 überzeugend` : undefined} tone={(r.t_stat ?? 0) >= 2 ? "good" : "bad"} />
            <Tile delay={120} label="Max. Rückgang" value={r.max_dd_pct != null ? `${num(r.max_dd_pct)} %` : money(r.max_dd)} hint={`längste Verlustserie ${r.longest_losing_streak} Trades (${money(r.worst_losing_run)})`} />
            <Tile delay={180} label="Profit-Faktor" value={num(r.profit_factor)} hint={`Trefferquote ${num(r.win_rate * 100, 0)} % · Ø Gewinn/Verlust ${num(r.payoff)}`} tone={(r.profit_factor ?? 0) > 1.2 ? "good" : "bad"} />
          </section>

          {/* Warnsignale */}
          <section className={card}>
            <h3 className="font-semibold">Was auffällt</h3>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {r.findings.map((f, i) => (
                <div
                  key={f.title}
                  className={`animate-fade-up rounded-xl p-4 ring-1 ${LEVEL[f.level].bg} ${LEVEL[f.level].ring}`}
                  style={{ animationDelay: `${i * 70}ms` }}
                >
                  <p className={`flex items-center gap-2 text-sm font-semibold ${LEVEL[f.level].text}`}>
                    <span className={`h-2 w-2 rounded-full ${LEVEL[f.level].dot}`} />
                    {f.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-white/70">{f.text}</p>
                </div>
              ))}
            </div>
            {(r.martingale || r.grid || r.no_sl_share != null) && (
              <p className="mt-4 text-[11px] text-white/45">
                {r.martingale && `Lots nach Verlust Ø ${num(r.martingale.lots_after_loss, 3)}, nach Gewinn Ø ${num(r.martingale.lots_after_win, 3)} (min. ${num(r.martingale.min_lots, 3)}, max. ${num(r.martingale.max_lots, 3)}). `}
                {r.grid && `Gleichzeitig offen: bis zu ${r.grid.max_same_symbol} im selben Markt, ${r.grid.max_total} insgesamt. `}
                {r.no_sl_share != null && `Ohne Stop-Loss: ${num(r.no_sl_share * 100, 0)} %.`}
              </p>
            )}
          </section>

          {/* Kontokurve + Monate */}
          <section className={card}>
            <h3 className="mb-4 font-semibold">Kontoverlauf</h3>
            <EquityChart points={r.equity} baseline={r.start_balance ?? 0} format={(x) => money(x)} />
            <p className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">
              Monate · {r.profitable_months} im Plus
            </p>
            <div className="flex h-24 items-center gap-[3px]">
              {(() => {
                const mx = Math.max(1, ...r.monthly.map((m) => Math.abs(m.profit)));
                return r.monthly.map((m, i) => (
                  <div key={m.month} className="flex h-full flex-1 flex-col" title={`${m.month}: ${signed(m.profit)}${m.pct != null ? ` (${num(m.pct)} %)` : ""}`}>
                    <div className="flex h-1/2 items-end">
                      {m.profit >= 0 && <div className="animate-fade-up w-full rounded-t-sm bg-emerald-400/80" style={{ height: `${(m.profit / mx) * 100}%`, animationDelay: `${i * 15}ms` }} />}
                    </div>
                    <div className="flex h-1/2 items-start">
                      {m.profit < 0 && <div className="animate-fade-up w-full rounded-b-sm bg-red-400/80" style={{ height: `${(-m.profit / mx) * 100}%`, animationDelay: `${i * 15}ms` }} />}
                    </div>
                  </div>
                ));
              })()}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-white/40">
              <span>{r.monthly[0]?.month}</span>
              <span>{r.monthly[r.monthly.length - 1]?.month}</span>
            </div>
          </section>

          {/* Monte Carlo */}
          <section className={card}>
            <h3 className="mb-1 font-semibold">Wie hätte es auch ausgehen können?</h3>
            <p className="mb-4 text-xs text-white/50">Monte-Carlo-Simulation mit den Trades des Anbieters</p>
            <MonteCarlo r={r} />
          </section>

          <p className="text-center text-[11px] text-white/40">
            Statistische Auswertung vergangener Trades – keine Finanzberatung. Auch ein grünes Urteil heißt: erst im Demo-Konto mitlaufen lassen.
          </p>
        </>
      )}
    </div>
  );
}
