"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import FitnessChart from "./FitnessChart";
import type { EvolveCandidate, EvolveJob } from "./types";
import type { InstrumentInfo } from "@/app/components/strategies/types";
import { describeFilter } from "@/app/components/strategies/types";
import type { Summary, Verdict } from "@/app/components/search/types";

const card = "rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl";
const input =
  "w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-sm text-white [color-scheme:dark] focus:border-fuchsia-300/60 focus:outline-none";

const fmtR = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(3).replace(".", ",").replace("-", "−")} R`;
const fmtT = (v: number | null) => (v == null ? "–" : v.toFixed(2).replace(".", ",").replace("-", "−"));
const fmtPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",").replace("-", "−")} %`;
const fmtEur = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString("de-DE")} €`;

function yearsFromLabel(label: string): number {
  const m = label.match(/(\d{4})[–-](\d{2,4})/);
  if (!m) return 1;
  const start = Number(m[1]);
  const end = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return Math.max(1, end - start + 1);
}

type SimResult = { totalPct: number; pctPa: number; pctMonth: number; eurMonth: number; years: number };

function simReturn(s: Summary, periodLabel: string, account = 100_000, riskPct = 0.5): SimResult {
  const totalR = s.avg_r * s.n;
  const totalPct = totalR * riskPct;
  const totalEur = totalPct / 100 * account;
  const years = yearsFromLabel(periodLabel);
  const months = years * 12;
  return { totalPct, pctPa: totalPct / years, pctMonth: totalPct / months, eurMonth: totalEur / months, years };
}

const VERDICT: Record<Verdict, { label: string; className: string; hint: string }> = {
  hält: { label: "✓ hält auf 2020–22", className: "bg-emerald-400/20 text-emerald-200 ring-emerald-300/40", hint: "Auf den Prüfjahren weiter positiv (t ≥ 1)" },
  schwach: { label: "◐ schwach", className: "bg-sky-400/15 text-sky-200 ring-sky-300/40", hint: "Positiv, aber kaum von Zufall zu unterscheiden" },
  zerfällt: { label: "✗ zerfällt", className: "bg-red-400/15 text-red-200 ring-red-300/40", hint: "Auf den Prüfjahren negativ – typisch Zufallstreffer" },
  "zu wenig Prüfdaten": { label: "? wenig Daten", className: "bg-white/5 text-white/50 ring-white/15", hint: "Zu wenige Trades 2020–2022" },
};

const KIND_BADGE: Record<string, string> = {
  breakout: "bg-fuchsia-400/15 text-fuchsia-100 ring-fuchsia-300/30",
  sweep: "bg-violet-400/15 text-violet-100 ring-violet-300/30",
  bounce: "bg-fuchsia-400/15 text-fuchsia-100 ring-fuchsia-300/30",
  pullback: "bg-violet-400/15 text-violet-100 ring-violet-300/30",
};

function useTween(target: number, ms = 700) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const cur = a + (target - a) * (1 - Math.pow(1 - k, 3));
      from.current = cur;
      setValue(cur);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function Tile({ label, value, hint, delay = 0 }: { label: string; value: string; hint?: string; delay?: number }) {
  return (
    <div className={`animate-pop-in ${card}`} style={{ animationDelay: `${delay}ms` }}>
      <p className="text-sm text-white/60">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-2 text-xs text-white/40">{hint}</p>}
    </div>
  );
}

function Period({ title, s, tone }: { title: string; s: Summary | null | undefined; tone: string }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${tone}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">{title}</p>
      {s ? (
        <>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${s.avg_r > 0 ? "text-emerald-300" : "text-red-300"}`}>{fmtR(s.avg_r)}</p>
          <p className="text-[11px] text-white/50">t {fmtT(s.t_stat)} · {s.n} Trades · {Math.round(s.win_rate * 100)} %</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-white/40">–</p>
      )}
    </div>
  );
}

function YearBars({ c }: { c: EvolveCandidate }) {
  const years = Array.from({ length: 13 }, (_, i) => 2010 + i);
  const value = (y: number) => c.dev.years[y] ?? c.val?.years[y];
  const max = Math.max(1, ...years.map((y) => Math.abs(value(y) ?? 0)));
  return (
    <div className="flex h-16 items-center gap-[3px]">
      {years.map((y) => {
        const v = value(y);
        const period = y <= 2019 ? "dev" : "val";
        const h = v == null ? 0 : (Math.abs(v) / max) * 28;
        const color = v == null ? "" : v >= 0 ? "bg-emerald-400" : "bg-red-400";
        const frame = period === "dev" ? "bg-fuchsia-400/[0.06]" : "bg-sky-400/10";
        return (
          <div key={y} className={`relative flex h-full flex-1 flex-col justify-center rounded-sm ${frame}`} title={`${y}: ${v == null ? "keine Trades" : `${v.toFixed(2)} R`}`}>
            <div className="flex h-1/2 items-end justify-center">{v != null && v >= 0 && <div className={`w-[60%] rounded-t-sm ${color}`} style={{ height: h }} />}</div>
            <div className="flex h-1/2 items-start justify-center">{v != null && v < 0 && <div className={`w-[60%] rounded-b-sm ${color} opacity-80`} style={{ height: h }} />}</div>
          </div>
        );
      })}
    </div>
  );
}

function EvolveCandidateCard({
  c,
  rank,
  onAdopt,
  adopted,
  busy,
}: {
  c: EvolveCandidate;
  rank: number;
  onAdopt: () => void;
  adopted?: boolean;
  busy?: "adopt" | null;
}) {
  const v = VERDICT[c.verdict];
  return (
    <div className={`animate-fade-up ${card} transition hover:border-fuchsia-300/30 hover:bg-white/[0.07]`} style={{ animationDelay: `${rank * 70}ms` }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-fuchsia-400/40 to-violet-500/40 text-sm font-semibold ring-1 ring-white/20">
            {rank}
          </span>
          <div>
            <p className="font-semibold">
              <span className="mr-2 rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-medium" title={c.symbol}>{c.symbol_label ?? c.symbol}</span>
              <span className={`mr-2 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ${KIND_BADGE[c.kind] ?? KIND_BADGE.breakout}`}>{c.kind_label}</span>
              {c.timing.label}
            </p>
            {c.timing.range && (
              <p className="mt-0.5 text-xs text-white/50">Spanne {c.timing.range} · Einstieg {c.timing.entry} · flat {c.timing.flat}</p>
            )}
            <p className="mt-1 text-xs text-white/70">{c.description}</p>
            {c.filters.map((f, i) => (
              <p key={i} className="mt-1 inline-block rounded-md bg-fuchsia-400/10 px-2 py-0.5 text-[11px] text-fuchsia-100 ring-1 ring-fuchsia-300/20">
                Filter: {describeFilter(f)}
              </p>
            ))}
          </div>
        </div>
        <span title={v.hint} className={`rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ${v.className}`}>{v.label}</span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Period title="Suche 2010–2019" s={c.dev} tone="bg-fuchsia-400/[0.06] ring-fuchsia-300/15" />
        <Period title="Prüfung 2020–2022" s={c.val} tone="bg-sky-400/[0.07] ring-sky-300/20" />
      </div>

      {/* Simulierter Gewinn */}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {[
          { label: "Suche 2010–2019", period: "2010–2019", s: c.dev },
          ...(c.val ? [{ label: "Prüfung 2020–2022", period: "2020–2022", s: c.val }] : []),
        ].map(({ label, period, s }) => {
          const sim = simReturn(s, period);
          return (
            <div key={label} className="rounded-lg bg-white/[0.03] px-3 py-2 ring-1 ring-white/10">
              <p className="text-[10px] text-white/50">{label} · 100k Konto</p>
              <p className={`text-lg font-bold tabular-nums ${sim.pctMonth > 0 ? "text-emerald-300" : "text-red-300"}`}>
                {fmtPct(sim.pctMonth)} / Monat
              </p>
              <p className={`text-xs tabular-nums ${sim.eurMonth > 0 ? "text-emerald-200/70" : "text-red-200/70"}`}>
                {fmtEur(sim.eurMonth)} / Monat · {fmtPct(sim.pctPa)} p.a.
              </p>
              <p className="text-[10px] text-white/40">{s.n} Trades · Win-Rate {Math.round(s.win_rate * 100)} % · 0,5 % Risiko/Trade</p>
            </div>
          );
        })}
      </div>

      <div className="mt-3">
        <YearBars c={c} />
        <div className="mt-1 flex justify-between text-[10px] text-white/40">
          <span>2010</span><span>Summe R je Jahr</span><span>2022</span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-white/10 pt-3 text-xs">
        {adopted ? (
          <>
            <span className="text-emerald-300">✓ Aktive Strategie</span>
            <a href="/" className="text-fuchsia-200 underline hover:text-white">Zum Dashboard →</a>
          </>
        ) : (
          <button
            onClick={onAdopt}
            disabled={busy != null}
            className="rounded-lg bg-white px-3 py-1.5 font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-6px_rgba(232,121,249,0.6)] disabled:opacity-50"
          >
            {busy === "adopt" ? "Wird aktiviert …" : "Übernehmen & aktivieren"}
          </button>
        )}
        <span className="text-white/40">
          Max. Rückgang {c.dev.max_dd_r.toLocaleString("de-DE")} R · Profit-Faktor {c.dev.profit_factor?.toLocaleString("de-DE") ?? "–"}
        </span>
      </div>
    </div>
  );
}

export default function EvolveWorkbench() {
  const [job, setJob] = useState<EvolveJob | null>(null);
  const [markets, setMarkets] = useState<InstrumentInfo[]>([]);
  const [symbols, setSymbols] = useState<string[]>(["GBPUSD", "USDJPY"]);
  const [cost, setCost] = useState(1);
  const [generations, setGenerations] = useState(40);
  const [popSize, setPopSize] = useState(200);
  const [error, setError] = useState<string | null>(null);
  const [adoptBusy, setAdoptBusy] = useState<string | null>(null);
  const [adopted, setAdopted] = useState<Record<string, boolean>>({});

  async function adoptCandidate(c: EvolveCandidate) {
    setAdoptBusy(c.id);
    setError(null);
    try {
      const res = await apiFetch("/strategies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spec: c.spec,
          source_text: `Evolution am ${new Date().toLocaleDateString("de-DE")}: ${c.timing.label} (${c.symbol}) – ${c.description}`,
        }),
      });
      if (!res.ok) { const d = await res.json().catch(() => null); throw new Error(d?.detail ?? `Fehler ${res.status}`); }
      const strategy = await res.json();
      const act = await apiFetch("/system/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ strategy_id: strategy.id }),
      });
      if (!act.ok) { const d = await act.json().catch(() => null); throw new Error(d?.detail ?? `Fehler ${act.status}`); }
      setAdopted((a) => ({ ...a, [c.id]: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Übernehmen fehlgeschlagen");
    } finally {
      setAdoptBusy(null);
    }
  }

  useEffect(() => {
    apiFetch("/instruments").then((r) => (r.ok ? r.json() : [])).catch(() => [])
      .then((list: InstrumentInfo[]) => {
        const avail = list.filter((m) => m.available);
        setMarkets(avail);
        if (avail.length) setSymbols(avail.map((m) => m.symbol));
      });
  }, []);

  useEffect(() => {
    apiFetch("/evolve/latest").then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j: EvolveJob | null) => j && setJob(j));
  }, []);

  const running = job?.status === "running";
  useEffect(() => {
    if (!running || !job) return;
    const id = setInterval(() => {
      apiFetch(`/evolve/${job.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((j: EvolveJob | null) => j && setJob(j));
    }, 1200);
    return () => clearInterval(id);
  }, [running, job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null);
    try {
      const res = await apiFetch("/evolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbols, cost_factor: cost, generations, pop_size: popSize }),
      });
      if (!res.ok) { const d = await res.json().catch(() => null); throw new Error(d?.detail ?? `Fehler ${res.status}`); }
      setJob(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backend nicht erreichbar");
    }
  }

  const progress = job ? (running ? job.gen_done / Math.max(job.gen_total, 1) : job.status === "done" ? 1 : 0) : 0;
  const progressTween = useTween(progress * 100, 500);
  const result = job?.result;
  const holding = result?.candidates.filter((c) => c.verdict === "hält").length ?? 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Evolution</h1>
        <p className="mt-2 text-white/60">
          Genetischer Algorithmus: erzeugt, testet und kreuzt Strategien über Generationen.
        </p>
      </div>

      {/* Einstellungen */}
      <section className={card}>
        <h2 className="font-semibold">Einstellungen</h2>
        <p className="mt-1 text-xs text-white/50">
          Vier Bausteine (Ausbruch, Sweep, Abpraller, Rücksetzer) × alle Zeitpläne je Markt.
          Gesucht auf 2010–2019, geprüft auf 2020–2022.
        </p>

        <div className="mt-5 flex flex-wrap items-end gap-5">
          <div>
            <p className="mb-1.5 text-xs text-white/60">Märkte</p>
            <div className="flex gap-2">
              {(markets.length ? markets : [{ symbol: "GBPUSD", label: "GBP/USD" }, { symbol: "USDJPY", label: "USD/JPY" }]).map((m) => {
                const on = symbols.includes(m.symbol);
                return (
                  <button key={m.symbol} disabled={running}
                    onClick={() => setSymbols(on ? symbols.filter((x) => x !== m.symbol) : [...symbols, m.symbol])}
                    className={`rounded-lg px-3 py-1.5 text-sm ring-1 transition ${on ? "bg-white/15 text-white ring-fuchsia-300/50" : "text-white/50 ring-white/15 hover:text-white"}`}>
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="text-xs text-white/60">
            Generationen
            <input type="number" min={5} max={200} value={generations} disabled={running}
              onChange={(e) => setGenerations(Number(e.target.value))}
              className={`mt-1.5 block w-20 ${input}`} />
          </label>
          <label className="text-xs text-white/60">
            Population
            <input type="number" min={50} max={1000} step={50} value={popSize} disabled={running}
              onChange={(e) => setPopSize(Number(e.target.value))}
              className={`mt-1.5 block w-24 ${input}`} />
          </label>
          <label className="text-xs text-white/60">
            Kosten (× Standard)
            <input type="number" step="0.25" min={0} max={5} value={cost} disabled={running}
              onChange={(e) => setCost(Number(e.target.value))}
              className={`mt-1.5 block w-24 ${input}`} />
          </label>
          <button onClick={start} disabled={running || symbols.length === 0}
            className="rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)] disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none">
            {running ? "Evolviert …" : job?.status === "done" ? "Neue Evolution" : "Evolution starten"}
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      </section>

      {/* Fortschritt */}
      {job && (
        <section className={card}>
          <div className="flex items-baseline justify-between text-xs text-white/60">
            <span>{job.status === "error" ? `Fehler: ${job.error}` : job.phase}</span>
            <span className="tabular-nums">{Math.round(progressTween)} % · {job.seconds.toLocaleString("de-DE")} s</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full bg-[linear-gradient(90deg,#e879f9,#a78bfa,#e879f9)] bg-[length:200%_100%] transition-[width] duration-500 ${running ? "animate-shimmer" : ""}`}
              style={{ width: `${progressTween}%` }}
            />
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_260px] lg:items-start">
            <FitnessChart history={job.history} running={running} />
            <div className="space-y-3">
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Generation</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">{job.gen_done} / {job.gen_total}</p>
              </div>
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Bester t-Wert (2010–2019)</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-fuchsia-200">{job.best ? fmtT(job.best.t) : "–"}</p>
                {job.best && <p className="mt-1 text-[11px] text-white/45">{job.best.label} · {job.best.n} Trades</p>}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Ergebnis */}
      {result && (
        <>
          <section className="grid gap-5 sm:grid-cols-4">
            <Tile label="Bewertungen" value={result.n_evaluated.toLocaleString("de-DE")} hint={`in ${job?.seconds.toLocaleString("de-DE")} s`} delay={0} />
            <Tile label="Zufallsgrenze" value={`t ≈ ${fmtT(result.chance_t)}`} hint="bester Zufallstreffer bei so vielen Versuchen" delay={80} />
            <Tile label="Bester t (Evolution)" value={job?.best ? `t = ${fmtT(job.best.t)}` : "–"} hint="bester aller Genome auf 2010–2019" delay={160} />
            <Tile label="Halten auf 2020–22" value={`${holding} / ${result.candidates.length}`} hint="positiv, t ≥ 1" delay={240} />
          </section>

          {holding === 0 ? (
            <div className={`${card} border-amber-300/20 text-sm`}>
              <p className="font-semibold">Kein Kandidat hält auf den Prüfjahren</p>
              <p className="mt-1 text-white/70 leading-relaxed">
                {result.candidates.length > 0
                  ? "Die Evolution hat Kandidaten gefunden, aber keiner überlebt die Prüfung auf 2020–2022. Mehr Generationen, andere Märkte oder ein breiterer Suchraum könnten helfen."
                  : "Keine lebensfähigen Strategien gefunden. Versuche mehr Generationen oder eine größere Population."}
              </p>
            </div>
          ) : (
            <div className={`${card} border-emerald-300/20 text-sm text-white/80`}>
              {holding} Kandidat{holding > 1 ? "en" : ""} hält auf 2020–2022 – trotzdem erst mit einem Vorwärtstest vertrauen.
            </div>
          )}

          <section className="space-y-4">
            {result.candidates.map((c, i) => (
              <EvolveCandidateCard
                key={`${job?.id}-${c.id}`}
                c={c}
                rank={i + 1}
                onAdopt={() => adoptCandidate(c)}
                adopted={adopted[c.id]}
                busy={adoptBusy === c.id ? "adopt" : null}
              />
            ))}
          </section>
        </>
      )}
    </div>
  );
}
