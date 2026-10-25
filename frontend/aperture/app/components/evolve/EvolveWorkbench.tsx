"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import FitnessChart from "./FitnessChart";
import type { EvolveCandidate, EvolveJob } from "./types";
import type { InstrumentInfo } from "@/app/components/strategies/types";
import { describeFilter } from "@/app/components/strategies/types";

const fmtR = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(3).replace(".", ",").replace("-", "−")} R`;
const fmtT = (v: number | null) => (v == null ? "–" : v.toFixed(2).replace(".", ",").replace("-", "−"));

const VERDICT: Record<string, { label: string; cls: string }> = {
  "hält": { label: "✓ hält", cls: "bg-emerald-400/20 text-emerald-200 ring-emerald-300/40" },
  schwach: { label: "◐ schwach", cls: "bg-sky-400/15 text-sky-200 ring-sky-300/40" },
  zerfällt: { label: "✗ zerfällt", cls: "bg-red-400/15 text-red-200 ring-red-300/40" },
  "zu wenig Prüfdaten": { label: "? wenig Daten", cls: "bg-white/5 text-white/50 ring-white/15" },
};

const KIND_COLOR: Record<string, string> = {
  breakout: "bg-fuchsia-400/15 text-fuchsia-100 ring-fuchsia-300/30",
  sweep: "bg-violet-400/15 text-violet-100 ring-violet-300/30",
  bounce: "bg-teal-400/15 text-teal-100 ring-teal-300/30",
  pullback: "bg-amber-400/15 text-amber-100 ring-amber-300/30",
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

function CandidateRow({ c, rank }: { c: EvolveCandidate; rank: number }) {
  const v = VERDICT[c.verdict] ?? VERDICT["zu wenig Prüfdaten"];
  return (
    <div className="animate-fade-up rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-xl transition hover:border-fuchsia-300/30 hover:bg-white/[0.07]"
         style={{ animationDelay: `${rank * 60}ms` }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-fuchsia-400/40 to-violet-500/40 text-sm font-semibold ring-1 ring-white/20">{rank}</span>
          <div>
            <p className="font-semibold">
              <span className="mr-2 rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-medium">{c.symbol_label ?? c.symbol}</span>
              <span className={`mr-2 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ${KIND_COLOR[c.kind] ?? KIND_COLOR.breakout}`}>{c.kind_label}</span>
              {c.timing.label}
            </p>
            <p className="mt-1 text-xs text-white/70">{c.description}</p>
            {c.filters.map((f, i) => (
              <p key={i} className="mt-1 inline-block rounded-md bg-fuchsia-400/10 px-2 py-0.5 text-[11px] text-fuchsia-100 ring-1 ring-fuchsia-300/20">
                Filter: {describeFilter(f)}
              </p>
            ))}
          </div>
        </div>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ${v.cls}`}>{v.label}</span>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl bg-fuchsia-400/[0.06] p-3 ring-1 ring-fuchsia-300/15">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">Suche 2010–2019</p>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${c.dev.avg_r > 0 ? "text-emerald-300" : "text-red-300"}`}>{fmtR(c.dev.avg_r)}</p>
          <p className="text-[11px] text-white/50">t {fmtT(c.dev.t_stat)} · {c.dev.n} Trades · {Math.round(c.dev.win_rate * 100)} %</p>
        </div>
        <div className="rounded-xl bg-sky-400/[0.07] p-3 ring-1 ring-sky-300/20">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">Prüfung 2020–2022</p>
          {c.val ? (
            <>
              <p className={`mt-1 text-lg font-semibold tabular-nums ${c.val.avg_r > 0 ? "text-emerald-300" : "text-red-300"}`}>{fmtR(c.val.avg_r)}</p>
              <p className="text-[11px] text-white/50">t {fmtT(c.val.t_stat)} · {c.val.n} Trades · {Math.round(c.val.win_rate * 100)} %</p>
            </>
          ) : <p className="mt-1 text-sm text-white/40">–</p>}
        </div>
      </div>
      <p className="mt-3 text-[11px] text-white/40">
        Max. Rückgang {c.dev.max_dd_r.toLocaleString("de-DE")} R · Profit-Faktor {c.dev.profit_factor?.toLocaleString("de-DE") ?? "–"}
      </p>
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
    <div className="space-y-6">
      {/* Kopf */}
      <section className="relative overflow-hidden rounded-3xl border border-teal-300/20 bg-gradient-to-br from-teal-500/20 via-emerald-600/10 to-cyan-700/10 p-7 backdrop-blur-xl">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 animate-float rounded-full bg-teal-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 animate-float rounded-full bg-emerald-500/20 blur-3xl [animation-delay:-6s]" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-200/80">KI baut Strategien</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Evolution</h2>
          <p className="mt-2 max-w-3xl text-sm text-white/70">
            Ein genetischer Algorithmus erzeugt zufällige Strategien aus vier Bausteinen (Ausbruch, Sweep-Umkehr,
            Abpraller, Rücksetzer), testet sie auf 2010–2019 und lässt die besten überleben. Kreuzung und Mutation
            erzeugen Nachwuchs; frisches Blut verhindert lokale Optima. Am Ende prüft er die Gewinner auf 2020–2022.
          </p>

          <div className="mt-5 flex flex-wrap items-end gap-4">
            <div>
              <p className="mb-1.5 text-xs text-white/60">Märkte</p>
              <div className="flex gap-2">
                {(markets.length ? markets : [{ symbol: "GBPUSD", label: "GBP/USD" }, { symbol: "USDJPY", label: "USD/JPY" }]).map((m) => {
                  const on = symbols.includes(m.symbol);
                  return (
                    <button key={m.symbol} disabled={running}
                      onClick={() => setSymbols(on ? symbols.filter((x) => x !== m.symbol) : [...symbols, m.symbol])}
                      className={`rounded-lg px-3 py-1.5 text-sm ring-1 transition ${on ? "bg-white/15 text-white ring-teal-300/50" : "text-white/50 ring-white/15 hover:text-white"}`}>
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
                className="mt-1.5 block w-20 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm text-white [color-scheme:dark] focus:border-teal-300/60 focus:outline-none" />
            </label>
            <label className="text-xs text-white/60">
              Population
              <input type="number" min={50} max={1000} step={50} value={popSize} disabled={running}
                onChange={(e) => setPopSize(Number(e.target.value))}
                className="mt-1.5 block w-24 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm text-white [color-scheme:dark] focus:border-teal-300/60 focus:outline-none" />
            </label>
            <label className="text-xs text-white/60">
              Kosten
              <input type="number" step="0.25" min={0} max={5} value={cost} disabled={running}
                onChange={(e) => setCost(Number(e.target.value))}
                className="mt-1.5 block w-20 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm text-white [color-scheme:dark] focus:border-teal-300/60 focus:outline-none" />
            </label>
            <button onClick={start} disabled={running || symbols.length === 0}
              className="group relative overflow-hidden rounded-xl bg-gradient-to-r from-teal-500 to-emerald-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-teal-500/30 transition hover:scale-[1.03] hover:shadow-teal-500/50 disabled:scale-100 disabled:opacity-60">
              <span className="absolute inset-0 animate-shimmer bg-[linear-gradient(110deg,transparent_25%,rgba(255,255,255,0.35)_50%,transparent_75%)] bg-[length:200%_100%] opacity-0 transition group-hover:opacity-100" />
              <span className="relative">{running ? "Evolviert …" : job?.status === "done" ? "Neue Evolution" : "Evolution starten"}</span>
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
        </div>
      </section>

      {/* Fortschritt */}
      {job && (
        <section className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
          <div className="flex items-baseline justify-between text-xs text-white/60">
            <span>{job.status === "error" ? `Fehler: ${job.error}` : job.phase}</span>
            <span className="tabular-nums">{Math.round(progressTween)} % · {job.seconds.toLocaleString("de-DE")} s</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
            <div className={`h-full rounded-full bg-[linear-gradient(90deg,#2dd4bf,#34d399,#2dd4bf)] bg-[length:200%_100%] transition-[width] duration-500 ${running ? "animate-shimmer" : ""}`}
                 style={{ width: `${progressTween}%` }} />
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
                <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-teal-200">{job.best ? fmtT(job.best.t) : "–"}</p>
                {job.best && <p className="mt-1 text-[11px] text-white/45">{job.best.label} · {job.best.n} Trades</p>}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Ergebnis */}
      {result && (
        <>
          <section className="grid gap-3 sm:grid-cols-4">
            {[
              { label: "Bewertungen", value: result.n_evaluated.toLocaleString("de-DE"), hint: `in ${job?.seconds.toLocaleString("de-DE")} s` },
              { label: "Zufallsgrenze", value: `t ≈ ${fmtT(result.chance_t)}`, hint: "bester Zufallstreffer bei so vielen Versuchen" },
              { label: "Bester t (Suche)", value: job?.best ? `t = ${fmtT(job.best.t)}` : "–", hint: "bester aller Genome auf 2010–2019" },
              { label: "Halten auf 2020–22", value: `${holding} / ${result.candidates.length}`, hint: "positiv, t ≥ 1" },
            ].map((s, i) => (
              <div key={s.label} className="animate-pop-in rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/10" style={{ animationDelay: `${i * 80}ms` }}>
                <p className="text-xs text-white/55">{s.label}</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight">{s.value}</p>
                <p className="mt-1 text-[11px] text-white/40">{s.hint}</p>
              </div>
            ))}
          </section>

          {holding === 0 ? (
            <div className="animate-fade-up rounded-2xl border border-amber-300/30 bg-amber-400/10 p-5 text-sm text-amber-100/90">
              <p className="font-semibold">Kein Kandidat hält auf den Prüfjahren</p>
              <p className="mt-1 leading-relaxed">
                {result.candidates.length > 0
                  ? "Die Evolution hat Kandidaten gefunden, aber keiner überlebt die Prüfung auf 2020–2022. Mehr Generationen, andere Märkte oder ein breiterer Suchraum könnten helfen."
                  : "Keine lebensfähigen Strategien gefunden. Versuche mehr Generationen oder eine größere Population."}
              </p>
            </div>
          ) : (
            <div className="animate-fade-up rounded-2xl border border-emerald-300/30 bg-emerald-400/10 p-5 text-sm text-emerald-100/90">
              {holding} Kandidat{holding > 1 ? "en" : ""} hält auf 2020–2022 – trotzdem erst mit einem Vorwärtstest vertrauen.
            </div>
          )}

          <section className="space-y-4">
            {result.candidates.map((c, i) => (
              <CandidateRow key={`${job?.id}-${c.id}`} c={c} rank={i + 1} />
            ))}
          </section>
        </>
      )}
    </div>
  );
}
