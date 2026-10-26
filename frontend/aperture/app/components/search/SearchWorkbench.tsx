"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import CandidateCard from "@/app/components/search/CandidateCard";
import ScatterPlot from "@/app/components/search/ScatterPlot";
import type { Candidate, SearchJob, Summary } from "@/app/components/search/types";
import type { InstrumentInfo } from "@/app/components/strategies/types";

const STEPS = [
  { key: "Raster", title: "Kursdaten vorbereiten", text: "2009–2025 laden, je Markt die passenden Zeitpläne als Raster" },
  { key: "Basis", title: "Varianten testen", text: "A1 + A2 × Stop × Ziel × Einstand × Spanne – nur auf 2010–2019" },
  { key: "Filter", title: "Filter kombinieren", text: "die besten 30 mit je einem der Merkmale" },
  { key: "Prüfung", title: "Prüfung 2020–2022", text: "nur die besten Kandidaten auf neuen Daten" },
];

const fmtT = (v: number) => v.toFixed(2).replace(".", ",").replace("-", "−");

function stepOf(job: SearchJob | null): number {
  if (!job) return -1;
  if (job.status === "done") return STEPS.length;
  const i = STEPS.findIndex((s) => job.phase.startsWith(s.key));
  return i === -1 ? 0 : i;
}

function progressOf(job: SearchJob | null): number {
  if (!job) return 0;
  if (job.status === "done") return 1;
  const step = stepOf(job);
  const frac = job.total ? job.done / job.total : 0;
  if (step === 0) return 0.22 * frac;
  if (step === 3) return 0.97;
  return 0.22 + 0.74 * frac;
}

// Zahl weich hochzählen lassen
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

async function readError(res: Response) {
  return (await res.json().catch(() => null))?.detail ?? `Fehler ${res.status}`;
}

export default function SearchWorkbench({ initialJob = null }: { initialJob?: SearchJob | null }) {
  const [job, setJob] = useState<SearchJob | null>(initialJob);
  const [markets, setMarkets] = useState<InstrumentInfo[]>([]);
  const [symbols, setSymbols] = useState<string[]>(["GBPUSD", "USDJPY"]);
  const [cost, setCost] = useState(1); // Faktor auf die Standardkosten je Markt
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState<{ id: string; what: "holdout" | "save" | "adopt" } | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [adopted, setAdopted] = useState<Record<string, boolean>>({});

  // Märkte mit Kursdaten vom Backend (neue Märkte = HistData-Ordner + Zeile in domain/instruments.py)
  useEffect(() => {
    apiFetch("/instruments")
      .then((res) => (res.ok ? res.json() : []))
      .catch(() => [])
      .then((list: InstrumentInfo[]) => {
        const available = list.filter((m) => m.available);
        setMarkets(available);
        if (available.length) setSymbols(available.map((m) => m.symbol));
      });
  }, []);

  // Beim Öffnen: letzte Suche wieder anzeigen (läuft sie noch, geht die Anzeige einfach weiter)
  useEffect(() => {
    apiFetch("/search/latest")
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((j: SearchJob | null) => j && setJob(j));
  }, []);

  // Solange die Suche läuft: alle 0,7 s Stand abholen
  const running = job?.status === "running";
  useEffect(() => {
    if (!running || !job) return;
    const id = setInterval(() => {
      apiFetch(`/search/${job.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
        .then((j: SearchJob | null) => j && setJob(j));
    }, 700);
    return () => clearInterval(id);
  }, [running, job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null);
    setSaved({});
    try {
      const res = await apiFetch("/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbols, cost_factor: cost }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setJob(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backend nicht erreichbar");
    }
  }

  async function runHoldout(c: Candidate) {
    if (!job) return;
    setConfirm(null);
    setBusy({ id: c.id, what: "holdout" });
    try {
      const res = await apiFetch(`/search/${job.id}/holdout/${c.id}`, { method: "POST" });
      if (!res.ok) throw new Error(await readError(res));
      const s: Summary = await res.json();
      setJob((j) => (j ? { ...j, holdout: { ...j.holdout, [c.id]: s } } : j));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Endtest fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  }

  async function save(c: Candidate) {
    setBusy({ id: c.id, what: "save" });
    try {
      const res = await apiFetch("/strategies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spec: c.spec,
          source_text: `Automatisch gefunden mit der Strategie-Suche am ${new Date().toLocaleDateString("de-DE")}: ${c.timing.label} (${c.symbol}) – ${c.description}`,
        }),
      });
      if (!res.ok) throw new Error(await readError(res));
      const strategy = await res.json();
      setSaved((s) => ({ ...s, [c.id]: strategy.id }));
    } catch (e) {
      setError(e instanceof Error ? `Speichern fehlgeschlagen: ${e.message}` : "Speichern fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  }

  async function adopt(c: Candidate) {
    setBusy({ id: c.id, what: "adopt" });
    try {
      let strategyId = saved[c.id];
      if (!strategyId) {
        const res = await apiFetch("/strategies", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            spec: c.spec,
            source_text: `Automatisch gefunden mit der Strategie-Suche am ${new Date().toLocaleDateString("de-DE")}: ${c.timing.label} (${c.symbol}) – ${c.description}`,
          }),
        });
        if (!res.ok) throw new Error(await readError(res));
        const strategy = await res.json();
        strategyId = strategy.id;
        setSaved((s) => ({ ...s, [c.id]: strategyId! }));
      }
      const act = await apiFetch("/system/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ strategy_id: strategyId }),
      });
      if (!act.ok) throw new Error(await readError(act));
      setAdopted((a) => ({ ...a, [c.id]: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Übernehmen fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  }

  const step = stepOf(job);
  const progress = progressOf(job);
  const tested = job?.result?.n_tested ?? (step >= 1 ? job?.done ?? 0 : 0);
  const testedTween = useTween(tested);
  const progressTween = useTween(progress * 100, 500);
  const result = job?.result;
  // bester t-Wert ALLER getesteten Varianten (nicht nur der gezeigten) – das ist der Wert, der gegen die Zufallsgrenze zählt
  const bestDevT = result ? (job?.best?.t ?? Math.max(...result.candidates.map((c) => c.dev.t_stat ?? -99))) : null;
  const holding = result?.candidates.filter((c) => c.verdict === "hält").length ?? 0;

  return (
    <div className="space-y-6">
      {/* Kopf */}
      <section className="relative overflow-hidden rounded-3xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/20 via-violet-600/10 to-indigo-700/10 p-7 backdrop-blur-xl">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 animate-float rounded-full bg-fuchsia-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 animate-float rounded-full bg-violet-500/20 blur-3xl [animation-delay:-6s]" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-fuchsia-200/80">Aperture sucht selbst</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Strategie-Suche</h2>
          <p className="mt-2 max-w-3xl text-sm text-white/70">
            Tausende Varianten von A1 (Ausbruch) und A2 (Sweep-Umkehr) auf Devisen, Metallen und Indizes – über die passenden
            Tageszeiten je Markt (bei Indizes inkl. US-Eröffnung), alle Parameter und 13 Merkmals-Filter.
            Gesucht wird nur auf 2010–2019, geprüft auf 2020–2022. Die Jahre ab 2023 bleiben gesperrt, bis du einen
            Kandidaten bewusst freischaltest.
          </p>

          <div className="mt-5 flex overflow-hidden rounded-xl text-xs ring-1 ring-white/10">
            <div className="flex-[10] bg-fuchsia-500/25 px-3 py-2"><b>Suche</b> · 2010–2019</div>
            <div className="flex-[3] bg-sky-500/20 px-3 py-2"><b>Prüfung</b> · 2020–22</div>
            <div className="flex-[3] bg-amber-300/10 px-3 py-2 text-amber-100/80"><b>🔒 Endtest</b> · 2023–25</div>
          </div>

          <div className="mt-5 flex flex-wrap items-end gap-4">
            <div>
              <p className="mb-1.5 text-xs text-white/60">Märkte</p>
              <div className="flex gap-2">
                {(markets.length ? markets : [{ symbol: "GBPUSD", label: "GBP/USD" }, { symbol: "USDJPY", label: "USD/JPY" }]).map((m) => {
                  const on = symbols.includes(m.symbol);
                  const info = markets.find((x) => x.symbol === m.symbol);
                  return (
                    <button
                      key={m.symbol}
                      disabled={running}
                      onClick={() => setSymbols(on ? symbols.filter((x) => x !== m.symbol) : [...symbols, m.symbol])}
                      title={info ? `${m.symbol} · Daten ${info.years?.join("–")} · Kosten ${info.cost_bp != null ? `${info.cost_bp} bp vom Kurs` : `${info.cost_pips} ${info.unit}`}` : m.symbol}
                      className={`rounded-lg px-3 py-1.5 text-sm ring-1 transition ${on ? "bg-white/15 text-white ring-fuchsia-300/50" : "text-white/50 ring-white/15 hover:text-white"}`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="text-xs text-white/60">
              Kosten (× Standard je Markt)
              <input
                type="number"
                step="0.25"
                min={0}
                max={5}
                value={cost}
                disabled={running}
                onChange={(e) => setCost(Number(e.target.value))}
                className="mt-1.5 block w-28 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-sm text-white [color-scheme:dark] focus:border-fuchsia-300/60 focus:outline-none"
              />
            </label>
            <button
              onClick={start}
              disabled={running || symbols.length === 0}
              className="group relative overflow-hidden rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-fuchsia-500/30 transition hover:scale-[1.03] hover:shadow-fuchsia-500/50 disabled:scale-100 disabled:opacity-60"
            >
              <span className="absolute inset-0 animate-shimmer bg-[linear-gradient(110deg,transparent_25%,rgba(255,255,255,0.35)_50%,transparent_75%)] bg-[length:200%_100%] opacity-0 transition group-hover:opacity-100" />
              <span className="relative">{running ? "Sucht …" : job?.status === "done" ? "Neue Suche starten" : "Suche starten"}</span>
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
        </div>
      </section>

      {/* Ablauf + Live-Grafik */}
      {job && (
        <section className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
          <div className="grid gap-3 md:grid-cols-4">
            {STEPS.map((s, i) => {
              const state = i < step ? "done" : i === step ? "active" : "todo";
              return (
                <div
                  key={s.key}
                  className={`relative rounded-xl p-3 ring-1 transition ${state === "active" ? "bg-fuchsia-400/10 ring-fuchsia-300/40" : state === "done" ? "bg-emerald-400/[0.06] ring-emerald-300/20" : "ring-white/10"}`}
                >
                  <div className="flex items-center gap-2">
                    <span className="relative grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold ring-1 ring-white/20">
                      {state === "active" && <span className="absolute inset-0 animate-ping-slow rounded-full bg-fuchsia-400/40" />}
                      <span className={state === "done" ? "text-emerald-300" : state === "active" ? "text-fuchsia-200" : "text-white/40"}>
                        {state === "done" ? "✓" : i + 1}
                      </span>
                    </span>
                    <p className={`text-sm font-medium ${state === "todo" ? "text-white/45" : ""}`}>{s.title}</p>
                  </div>
                  <p className="mt-1.5 text-[11px] text-white/45">{s.text}</p>
                </div>
              );
            })}
          </div>

          <div className="mt-5">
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
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_260px] lg:items-start">
            <ScatterPlot
              points={job.points}
              tested={Math.max(tested, 2)}
              running={running}
              highlight={result?.candidates.map((c) => [c.dev.n, c.dev.t_stat ?? 0] as [number, number])}
            />
            <div className="space-y-3">
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Varianten getestet</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">{Math.round(testedTween).toLocaleString("de-DE")}</p>
              </div>
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Bester t-Wert bisher (2010–2019)</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-fuchsia-200">{job.best ? fmtT(job.best.t) : "–"}</p>
                {job.best && <p className="mt-1 text-[11px] text-white/45">{job.best.label} · {job.best.n} Trades</p>}
              </div>
              <p className="text-[11px] leading-relaxed text-white/45">
                Jeder Punkt ist eine getestete Variante. Die gelbe Linie steigt mit jedem Versuch: So hoch kommt der beste
                Zufallstreffer bei so vielen Versuchen. Was darunter liegt, kann Glück sein.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Ergebnis */}
      {result && (
        <>
          <section className="grid gap-3 sm:grid-cols-4">
            {[
              { label: "Varianten getestet", value: result.n_tested.toLocaleString("de-DE"), hint: `in ${job?.seconds.toLocaleString("de-DE")} s` },
              { label: "Zufallsgrenze", value: `t ≈ ${fmtT(result.chance_t)}`, hint: "bester Zufallstreffer bei so vielen Versuchen" },
              { label: "Bester t-Wert (Suche)", value: bestDevT != null ? `t = ${fmtT(bestDevT)}` : "–", hint: "beste aller Varianten auf 2010–2019" },
              { label: "Halten auf 2020–22", value: `${holding} / ${result.candidates.length}`, hint: "positiv, t ≥ 1" },
            ].map((s, i) => (
              <div key={s.label} className="animate-pop-in rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/10" style={{ animationDelay: `${i * 80}ms` }}>
                <p className="text-xs text-white/55">{s.label}</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight">{s.value}</p>
                <p className="mt-1 text-[11px] text-white/40">{s.hint}</p>
              </div>
            ))}
          </section>

          {bestDevT != null && bestDevT < result.chance_t ? (
            <div className="animate-fade-up rounded-2xl border border-amber-300/30 bg-amber-400/10 p-5 text-sm text-amber-100/90">
              <p className="font-semibold">Ehrliches Zwischenergebnis</p>
              <p className="mt-1 leading-relaxed">
                Kein Kandidat liegt über der Zufallsgrenze (t ≈ {fmtT(result.chance_t)}). Bei {result.n_tested.toLocaleString("de-DE")} Versuchen
                können auch die besten Varianten Glück gewesen sein. Was auf 2020–2022 „hält“, ist ein Kandidat – Gewissheit
                gibt erst der Endtest auf den gesperrten Jahren und danach ein Vorwärtstest.
              </p>
            </div>
          ) : (
            <div className="animate-fade-up rounded-2xl border border-emerald-300/30 bg-emerald-400/10 p-5 text-sm text-emerald-100/90">
              Mindestens ein Kandidat liegt über der Zufallsgrenze – trotzdem erst mit Endtest und Vorwärtstest vertrauen.
            </div>
          )}

          <section className="space-y-4">
            {result.candidates.map((c, i) => (
              <CandidateCard
                key={`${job?.id}-${c.id}`}
                c={c}
                rank={i + 1}
                holdout={job?.holdout[c.id]}
                periods={result.periods}
                onHoldout={() => setConfirm(c)}
                onSave={() => save(c)}
                onAdopt={() => adopt(c)}
                saved={!!saved[c.id]}
                adopted={adopted[c.id]}
                busy={busy?.id === c.id ? busy.what : null}
              />
            ))}
          </section>
        </>
      )}

      {/* Bestätigung Endtest */}
      {confirm && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setConfirm(null)}>
          <div className="animate-pop-in w-full max-w-md rounded-2xl border border-amber-300/30 bg-[#1a0030] p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-lg font-semibold">Endtest freischalten?</p>
            <p className="mt-2 text-sm leading-relaxed text-white/70">
              Der Kandidat <b>{confirm.symbol} · {confirm.timing.label}</b> wird auf <b>2023–2025</b> gerechnet – Daten, die die Suche
              nie gesehen hat. Das zählt nur, wenn du es <b>einmal</b> machst und danach nichts mehr am Kandidaten änderst.
              Wer nach dem Endtest weitersucht, macht die gesperrten Jahre zu Suchjahren.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 text-sm text-white/70 hover:text-white">Abbrechen</button>
              <button
                onClick={() => runHoldout(confirm)}
                className="rounded-lg bg-amber-300/20 px-4 py-2 text-sm font-medium text-amber-100 ring-1 ring-amber-200/40 hover:bg-amber-300/30"
              >
                Endtest starten
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
