"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import type { PatternBucket, PatternReport, PeriodStat, Verdict } from "@/app/components/patterns/types";
import {
  describeFilter,
  FEATURE_INFO,
  normalizeSpec,
  type FeatureFilter,
  type FilterFeature,
  type StoredStrategy,
} from "@/app/components/strategies/types";

const card = "rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl";
const input =
  "w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-sm text-white [color-scheme:dark] focus:border-fuchsia-300/60 focus:outline-none";

const SHORT: Record<string, string> = Object.fromEntries(
  Object.entries(FEATURE_INFO).map(([k, v]) => [k, v.short]),
);

const VERDICT: Record<Verdict, { label: string; className: string; hint: string }> = {
  bestätigt: { label: "✓ bestätigt", className: "bg-emerald-400/20 text-emerald-200 ring-emerald-300/40", hint: "Auffällig nach Korrektur und auf den Prüfjahren deutlich in dieselbe Richtung" },
  Kandidat: { label: "◐ Kandidat", className: "bg-sky-400/15 text-sky-200 ring-sky-300/40", hint: "Auffällig nach Korrektur, auf den Prüfjahren gleiche Richtung, aber noch schwach" },
  "nicht bestätigt": { label: "✗ nicht bestätigt", className: "bg-zinc-400/15 text-zinc-300 ring-zinc-300/30", hint: "Auffällig nach Korrektur, aber auf den Prüfjahren andersherum" },
  "Hinweis hält": { label: "◔ Hinweis hält", className: "bg-amber-400/15 text-amber-200 ring-amber-300/40", hint: "Nur ohne Korrektur auffällig – zeigt aber auch auf den Prüfjahren in dieselbe Richtung" },
  "Hinweis verschwindet": { label: "○ verschwindet", className: "bg-white/5 text-white/50 ring-white/15", hint: "Nur ohne Korrektur auffällig und auf den Prüfjahren weg – typisch für Zufall" },
  unauffällig: { label: "unauffällig", className: "bg-white/5 text-white/40 ring-white/10", hint: "" },
  "zu wenig Daten": { label: "zu wenig Daten", className: "bg-white/5 text-white/30 ring-white/10", hint: "" },
};

const fmtR = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2).replace(".", ",").replace("-", "−")} R`;
const fmtT = (v: number | null) => (v == null ? "–" : v.toFixed(2).replace(".", ",").replace("-", "−"));

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const v = VERDICT[verdict];
  return (
    <span title={v.hint} className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ${v.className}`}>
      {v.label}
    </span>
  );
}

// Gruppe vs. Rest als zwei Balken (gleiche Skala für dev und val)
function Compare({ title, stat, scale }: { title: string; stat: PeriodStat | null; scale: number }) {
  if (!stat) return null;
  const bar = (v: number, muted: boolean) => {
    const w = Math.min(50, (Math.abs(v) / scale) * 50);
    const color = v >= 0 ? (muted ? "bg-emerald-400/30" : "bg-emerald-400/80") : muted ? "bg-red-400/30" : "bg-red-400/80";
    return (
      <div className="relative h-3 flex-1 rounded bg-white/[0.04]">
        <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
        <div className={`absolute inset-y-0.5 rounded-sm ${color}`} style={v >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
      </div>
    );
  };
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-white/50">
        {title} · t {fmtT(stat.t_diff)}
      </p>
      <div className="flex items-center gap-2 text-xs">
        <span className="w-16 shrink-0 text-white/70">diese Tage</span>
        {bar(stat.avg_r, false)}
        <span className="w-16 shrink-0 text-right tabular-nums">{fmtR(stat.avg_r)}</span>
        <span className="w-10 shrink-0 text-right text-white/40">{stat.n}×</span>
      </div>
      <div className="flex items-center gap-2 text-xs">
        <span className="w-16 shrink-0 text-white/45">übrige</span>
        {bar(stat.rest_avg_r, true)}
        <span className="w-16 shrink-0 text-right tabular-nums text-white/60">{fmtR(stat.rest_avg_r)}</span>
        <span className="w-10 shrink-0 text-right text-white/30">{stat.rest_n}×</span>
      </div>
    </div>
  );
}

// Zelle der Übersicht: Farbe = besser (grün) / schlechter (rot) als die übrigen Tage auf dev, Stärke = |t|
function Cell({ b }: { b: PatternBucket }) {
  const t = b.dev.t_diff ?? 0;
  const strength = Math.min(1, Math.abs(t) / 3);
  const bg = t >= 0 ? `rgba(52, 211, 153, ${0.08 + strength * 0.45})` : `rgba(248, 113, 113, ${0.08 + strength * 0.45})`;
  const mark =
    b.verdict === "bestätigt" || b.verdict === "Kandidat" || b.verdict === "Hinweis hält"
      ? "ring-2 ring-amber-200/70"
      : b.verdict === "Hinweis verschwindet" || b.verdict === "nicht bestätigt"
        ? "outline-dashed outline-1 outline-white/35"
        : "";
  return (
    <div
      className={`min-w-[84px] flex-1 rounded-lg px-2 py-1.5 text-center ${mark} ${b.verdict === "zu wenig Daten" ? "opacity-40" : ""}`}
      style={{ background: bg }}
      title={`${b.label}\n2010–2019: ${fmtR(b.dev.avg_r)} (übrige ${fmtR(b.dev.rest_avg_r)}, t ${fmtT(b.dev.t_diff)}, ${b.dev.n} Trades)\n2020–2022: ${b.val ? `${fmtR(b.val.avg_r)} (übrige ${fmtR(b.val.rest_avg_r)}, t ${fmtT(b.val.t_diff)}, ${b.val.n} Trades)` : "–"}\n${VERDICT[b.verdict].hint}`}
    >
      <p className="truncate text-[10px] text-white/60">{b.label}</p>
      <p className="text-xs font-semibold tabular-nums">{fmtR(b.dev.avg_r)}</p>
      <p className="text-[10px] tabular-nums text-white/50">{b.val ? fmtR(b.val.avg_r) : "–"}</p>
    </div>
  );
}

export default function PatternWorkbench() {
  const [strategies, setStrategies] = useState<StoredStrategy[] | null>(null);
  const [strategyId, setStrategyId] = useState("");
  const [session, setSession] = useState("");
  const [report, setReport] = useState<PatternReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({}); // Fund → Name der gespeicherten Variante
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/strategies")
      .then((res) => (res.ok ? res.json() : []))
      .catch(() => [])
      .then((s: StoredStrategy[]) => {
        setStrategies(s);
        if (s[0]) {
          setStrategyId(s[0].id);
          setSession(s[0].spec.sessions[0]?.name ?? "");
        }
      });
  }, []);

  const strategy = strategies?.find((s) => s.id === strategyId);

  async function explore() {
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const res = await apiFetch(`/patterns/${strategyId}?session=${encodeURIComponent(session)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Fehler ${res.status}`);
      setReport(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unbekannter Fehler");
    } finally {
      setLoading(false);
    }
  }

  // Fund als Filter in eine KOPIE der Strategie übernehmen und speichern → danach im Backtest-Tab testen
  async function saveAsFilter(h: PatternReport["highlights"][number]) {
    if (!strategy || !report) return;
    const key = `${h.feature}-${h.label}`;
    // schlechter als der Rest → an diesen Tagen nicht handeln; besser → nur an diesen Tagen handeln
    const worse = (h.dev.t_diff ?? 0) < 0;
    const filter: FeatureFilter = {
      feature: h.feature as FilterFeature,
      mode: worse ? "skip" : "only",
      min: h.lo,
      max: h.hi,
      note: `Muster-Explorer: ${h.verdict} · ${report.periods.dev} ${fmtR(h.dev.avg_r)} vs. ${fmtR(h.dev.rest_avg_r)} · ${report.periods.val} ${h.val ? `${fmtR(h.val.avg_r)} vs. ${fmtR(h.val.rest_avg_r)}` : "–"}`,
    };
    const base = normalizeSpec(strategy.spec);
    const spec = {
      ...base,
      name: `${base.name} · Filter: ${describeFilter(filter)}`,
      sessions: base.sessions.map((s) => (s.name === report.session ? { ...s, filters: [...(s.filters ?? []), filter] } : s)),
    };
    setSaving(key);
    setError(null);
    try {
      const res = await apiFetch("/strategies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spec, source_text: strategy.source_text }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Fehler ${res.status}`);
      setSaved((prev) => ({ ...prev, [key]: spec.name }));
    } catch (e) {
      setError(e instanceof Error ? `Speichern fehlgeschlagen: ${e.message}` : "Speichern fehlgeschlagen");
    } finally {
      setSaving(null);
    }
  }

  const expected = report ? report.n_tests * 0.05 : 0;
  const scale = report
    ? Math.max(0.1, ...report.highlights.flatMap((h) => [h.dev.avg_r, h.dev.rest_avg_r, h.val?.avg_r ?? 0, h.val?.rest_avg_r ?? 0].map(Math.abs)))
    : 1;

  return (
    <div className="space-y-6">
      {/* Kopf + Steuerung */}
      <section className="rounded-2xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/15 to-violet-600/10 p-6 backdrop-blur-xl">
        <h2 className="text-xl font-semibold">Muster-Explorer</h2>
        <p className="mt-1 max-w-3xl text-sm text-white/70">
          Unter welchen Bedingungen laufen die Trades deiner Strategie besser oder schlechter als sonst? Gesucht wird nur auf
          2010–2019, geprüft auf 2020–2022 – die Jahre ab 2023 bleiben für den finalen Test gesperrt.
        </p>

        {strategies?.length === 0 ? (
          <p className="mt-4 text-sm text-white/70">
            <Link href="/strategies" className="underline">Lege zuerst eine Strategie an →</Link>
          </p>
        ) : (
          <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="text-xs text-white/60">
              Strategie
              <select
                className={`${input} mt-1`}
                value={strategyId}
                onChange={(e) => {
                  setStrategyId(e.target.value);
                  setSession(strategies?.find((s) => s.id === e.target.value)?.spec.sessions[0]?.name ?? "");
                }}
              >
                {strategies?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="text-xs text-white/60">
              Sitzung
              <select className={`${input} mt-1`} value={session} onChange={(e) => setSession(e.target.value)}>
                {strategy?.spec.sessions.map((s) => (
                  <option key={s.name} value={s.name}>{s.name} · {s.symbol}</option>
                ))}
              </select>
            </label>
            <button
              onClick={explore}
              disabled={!strategyId || loading}
              className="rounded-lg bg-fuchsia-500/80 px-5 py-2 text-sm font-medium text-white transition hover:bg-fuchsia-500 disabled:opacity-50"
            >
              {loading ? "Sucht …" : "Muster suchen"}
            </button>
          </div>
        )}
        {loading && (
          <p className="mt-4 text-xs text-white/60">
            Rechnet ~15 Sekunden: Kursdaten 2009–2022 laden → 14 Merkmale pro Tag → Backtest → jede Gruppe mit dem Rest
            vergleichen → Korrektur für Mehrfachtests → Prüfung auf 2020–2022 …
          </p>
        )}
        {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
      </section>

      {report && (
        <>
          {/* Datensplit + Überblick */}
          <section className={card}>
            <div className="flex overflow-hidden rounded-lg text-xs">
              <div className="flex-[10] bg-fuchsia-500/30 px-3 py-2">
                <p className="font-semibold">Suche · {report.periods.dev}</p>
                <p className="text-white/60">{report.n_trades.dev} Trades · Ø {fmtR(report.baseline.dev)}</p>
              </div>
              <div className="flex-[3] bg-sky-500/25 px-3 py-2">
                <p className="font-semibold">Prüfung · {report.periods.val}</p>
                <p className="text-white/60">{report.n_trades.val} Trades · Ø {fmtR(report.baseline.val)}</p>
              </div>
              <div className="flex-[3] bg-white/[0.06] px-3 py-2 text-white/50">
                <p className="font-semibold">🔒 Holdout · {report.periods.holdout}</p>
                <p>gesperrt</p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Gruppen getestet</p>
                <p className="mt-1 text-2xl font-semibold">{report.n_tests}</p>
                <p className="mt-1 text-[11px] text-white/40">rein zufällig ~{expected.toFixed(1).replace(".", ",")} „Treffer“ zu erwarten</p>
              </div>
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Auffällig auf 2010–2019</p>
                <p className="mt-1 text-2xl font-semibold">{report.n_hints + report.highlights.filter((h) => h.significant).length}</p>
                <p className="mt-1 text-[11px] text-white/40">
                  davon nach strenger Korrektur: {report.highlights.filter((h) => h.significant).length}
                </p>
              </div>
              <div className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <p className="text-xs text-white/55">Halten auf 2020–2022</p>
                <p className="mt-1 text-2xl font-semibold text-amber-200">
                  {report.n_hints_hold + report.highlights.filter((h) => h.verdict === "bestätigt" || h.verdict === "Kandidat").length}
                </p>
                <p className="mt-1 text-[11px] text-white/40">der Rest war sehr wahrscheinlich Zufall</p>
              </div>
            </div>
          </section>

          {/* Funde */}
          <section className={card}>
            <h3 className="font-semibold">Funde</h3>
            <p className="mt-1 text-xs text-white/50">
              Jede Gruppe wird mit allen übrigen Tagen verglichen. Oben die Suche (2010–2019), darunter dieselbe Gruppe mit
              denselben Grenzen auf den Prüfjahren.
            </p>
            {report.highlights.length === 0 ? (
              <p className="mt-4 text-sm text-white/60">Keine Gruppe ist auffällig – die Bedingungen ändern das Ergebnis nicht messbar.</p>
            ) : (
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {report.highlights.map((h) => (
                  <div
                    key={`${h.feature}-${h.label}`}
                    className={`rounded-xl p-4 ring-1 ${h.verdict === "Hinweis verschwindet" || h.verdict === "nicht bestätigt" ? "bg-white/[0.02] ring-white/10 opacity-70" : "bg-white/[0.05] ring-amber-200/30"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">
                          {SHORT[h.feature] ?? h.feature}: <span className="text-fuchsia-200">{h.label}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-white/45">{h.description}</p>
                      </div>
                      <VerdictBadge verdict={h.verdict} />
                    </div>
                    <div className="mt-3 space-y-3">
                      <Compare title={`Suche ${report.periods.dev}`} stat={h.dev} scale={scale} />
                      <Compare title={`Prüfung ${report.periods.val}`} stat={h.val} scale={scale} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs">
                      {saved[`${h.feature}-${h.label}`] ? (
                        <>
                          <span className="text-emerald-300">✓ Als Variante gespeichert</span>
                          <Link href="/backtests" className="text-fuchsia-200 underline hover:text-white">Jetzt backtesten →</Link>
                        </>
                      ) : (
                        <button
                          onClick={() => saveAsFilter(h)}
                          disabled={saving != null}
                          className="rounded-lg bg-white/10 px-3 py-1.5 text-white/80 ring-1 ring-white/15 transition hover:bg-white/15 hover:text-white disabled:opacity-50"
                          title="Speichert eine Kopie deiner Strategie mit diesem Filter – das Original bleibt unverändert"
                        >
                          {saving === `${h.feature}-${h.label}` ? "Speichert …" : (h.dev.t_diff ?? 0) < 0 ? "Als Filter testen: an diesen Tagen nicht handeln" : "Als Filter testen: nur an diesen Tagen handeln"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Übersicht aller Merkmale */}
          <section className={card}>
            <h3 className="font-semibold">Alle Merkmale</h3>
            <p className="mt-1 text-xs text-white/50">
              Pro Merkmal fünf Gruppen (Fünftel der Tage; Wochentag/Monat einzeln). Große Zahl = Ø R 2010–2019, kleine Zahl =
              2020–2022. Farbe = besser (grün) oder schlechter (rot) als die übrigen Tage, je kräftiger, desto deutlicher.
              Gelber Rahmen = Fund hält, gestrichelt = verschwindet. Für Details über eine Zelle fahren.
            </p>
            <div className="mt-5 space-y-3">
              {report.features.map((f) => (
                <div key={f.feature} className="grid gap-2 lg:grid-cols-[220px_1fr] lg:items-center">
                  <div title={f.description}>
                    <p className="text-sm text-white/85">{SHORT[f.feature] ?? f.feature}</p>
                    <p className="line-clamp-1 text-[10px] text-white/40">{f.description}</p>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {f.buckets.map((b) => <Cell key={b.label} b={b} />)}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-amber-300/25 bg-amber-400/10 p-5 text-xs leading-relaxed text-amber-100/90">
            <p className="font-semibold">So liest du das</p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>
                Bei {report.n_tests} Vergleichen findet man rein zufällig ~{expected.toFixed(0)} „auffällige“ Gruppen. Deshalb zählt
                nur, was auf den Prüfjahren in dieselbe Richtung zeigt.
              </li>
              <li>
                „Strenge Korrektur“ = Benjamini-Hochberg: höchstens ~{Math.round(report.fdr_q * 100)} % der Funde dürfen Zufall sein.
                Was das übersteht, ist ein echter Kandidat.
              </li>
              <li>
                Ein Fund ist noch keine Regel. Nächster Schritt: als Filter in die Strategie übernehmen, mit Kosten
                backtesten – und erst ganz am Ende einmal auf den gesperrten Jahren ab 2023 prüfen.
              </li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
