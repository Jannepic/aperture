"use client";

import Link from "next/link";
import type { Candidate, Summary, Verdict } from "@/app/components/search/types";
import { describeFilter } from "@/app/components/strategies/types";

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
  schwach: { label: "◐ schwach", className: "bg-sky-400/15 text-sky-200 ring-sky-300/40", hint: "Auf den Prüfjahren positiv, aber kaum von Zufall zu unterscheiden" },
  zerfällt: { label: "✗ zerfällt", className: "bg-red-400/15 text-red-200 ring-red-300/40", hint: "Auf den Prüfjahren negativ – typisch für einen Zufallstreffer" },
  "zu wenig Prüfdaten": { label: "? zu wenig Daten", className: "bg-white/5 text-white/50 ring-white/15", hint: "Zu wenige Trades 2020–2022" },
};

function Period({ title, s, tone, locked }: { title: string; s: Summary | null | undefined; tone: string; locked?: React.ReactNode }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${tone}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">{title}</p>
      {locked ?? (s ? (
        <>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${s.avg_r > 0 ? "text-emerald-300" : "text-red-300"}`}>{fmtR(s.avg_r)}</p>
          <p className="text-[11px] text-white/50">
            t {fmtT(s.t_stat)} · {s.n} Trades · {Math.round(s.win_rate * 100)} %
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-white/40">–</p>
      ))}
    </div>
  );
}

// Summe R je Jahr als Balken – Farbe zeigt, wofür das Jahr benutzt wurde (Suche / Prüfung / Endtest)
function YearBars({ c, holdout }: { c: Candidate; holdout?: Summary }) {
  const years = Array.from({ length: 16 }, (_, i) => 2010 + i);
  const value = (y: number) => c.dev.years[y] ?? c.val?.years[y] ?? holdout?.years[y];
  const max = Math.max(1, ...years.map((y) => Math.abs(value(y) ?? 0)));
  return (
    <div className="flex h-16 items-center gap-[3px]">
      {years.map((y) => {
        const v = value(y);
        const period = y <= 2019 ? "dev" : y <= 2022 ? "val" : "holdout";
        const lockedYear = period === "holdout" && !holdout;
        const h = v == null ? 0 : (Math.abs(v) / max) * 28;
        const color = v == null ? "" : v >= 0 ? "bg-emerald-400" : "bg-red-400";
        const frame = period === "dev" ? "bg-fuchsia-400/[0.06]" : period === "val" ? "bg-sky-400/10" : "bg-amber-300/10";
        return (
          <div key={y} className={`relative flex h-full flex-1 flex-col justify-center rounded-sm ${frame}`} title={`${y}: ${v == null ? (lockedYear ? "gesperrt" : "keine Trades") : `${v.toFixed(2)} R`}`}>
            {lockedYear ? (
              <span className="text-center text-[8px] text-amber-200/50">🔒</span>
            ) : (
              <>
                <div className="flex h-1/2 items-end justify-center">{v != null && v >= 0 && <div className={`w-[60%] rounded-t-sm ${color}`} style={{ height: h }} />}</div>
                <div className="flex h-1/2 items-start justify-center">{v != null && v < 0 && <div className={`w-[60%] rounded-b-sm ${color} opacity-80`} style={{ height: h }} />}</div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function CandidateCard({
  c,
  rank,
  holdout,
  periods,
  onHoldout,
  onSave,
  onAdopt,
  saved,
  adopted,
  busy,
}: {
  c: Candidate;
  rank: number;
  holdout?: Summary;
  periods: { dev: string; val: string; holdout: string };
  onHoldout: () => void;
  onSave: () => void;
  onAdopt?: () => void;
  saved?: boolean;
  adopted?: boolean;
  busy?: "holdout" | "save" | "adopt" | null;
}) {
  const v = VERDICT[c.verdict];
  return (
    <div
      className="animate-fade-up rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-xl transition hover:border-fuchsia-300/30 hover:bg-white/[0.07]"
      style={{ animationDelay: `${rank * 70}ms` }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-fuchsia-400/40 to-violet-500/40 text-sm font-semibold ring-1 ring-white/20">
            {rank}
          </span>
          <div>
            <p className="font-semibold">
              <span className="mr-2 rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-medium" title={c.symbol}>{c.symbol_label ?? c.symbol}</span>
              <span
                className={`mr-2 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ${c.kind === "sweep" ? "bg-violet-400/15 text-violet-100 ring-violet-300/30" : "bg-fuchsia-400/15 text-fuchsia-100 ring-fuchsia-300/30"}`}
              >
                {c.kind_label}
              </span>
              {c.timing.label}
            </p>
            <p className="mt-0.5 text-xs text-white/50">
              Spanne {c.timing.range} · Einstieg {c.timing.entry} · flat {c.timing.flat}
            </p>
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

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Period title={`Suche ${periods.dev}`} s={c.dev} tone="bg-fuchsia-400/[0.06] ring-fuchsia-300/15" />
        <Period title={`Prüfung ${periods.val}`} s={c.val} tone="bg-sky-400/[0.07] ring-sky-300/20" />
        <Period
          title={`Endtest ${periods.holdout}`}
          s={holdout}
          tone="bg-amber-300/[0.07] ring-amber-200/20"
          locked={
            holdout ? undefined : (
              <button
                onClick={onHoldout}
                disabled={busy != null}
                className="mt-1 w-full rounded-lg bg-amber-300/15 px-2 py-1.5 text-xs font-medium text-amber-100 ring-1 ring-amber-200/30 transition hover:bg-amber-300/25 disabled:opacity-50"
              >
                {busy === "holdout" ? "Rechnet …" : "🔒 Endtest freischalten"}
              </button>
            )
          }
        />
      </div>

      <div className="mt-4">
        <YearBars c={c} holdout={holdout} />
        <div className="mt-1 flex justify-between text-[10px] text-white/40">
          <span>2010</span>
          <span>Summe R je Jahr</span>
          <span>2025</span>
        </div>
      </div>

      {/* Simulierter Gewinn */}
      <div className="mt-4 grid gap-2 sm:grid-cols-3 border-t border-white/10 pt-3">
        {[
          { label: `Suche ${periods.dev}`, period: periods.dev, s: c.dev },
          ...(c.val ? [{ label: `Prüfung ${periods.val}`, period: periods.val, s: c.val }] : []),
          ...(holdout ? [{ label: `Endtest ${periods.holdout}`, period: periods.holdout, s: holdout }] : []),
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

      {/* Aktionen */}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
        {adopted ? (
          <>
            <span className="text-emerald-300">✓ Aktive Strategie</span>
            <Link href="/" className="text-fuchsia-200 underline hover:text-white">Zum Dashboard →</Link>
          </>
        ) : (
          <>
            {!saved && (
              <button
                onClick={onSave}
                disabled={busy != null}
                className="rounded-lg bg-white/10 px-3 py-1.5 text-white/85 ring-1 ring-white/15 transition hover:bg-white/15 hover:text-white disabled:opacity-50"
              >
                {busy === "save" ? "Speichert …" : "Speichern"}
              </button>
            )}
            {saved && <span className="text-emerald-300">✓ Gespeichert</span>}
            {onAdopt && (
              <button
                onClick={onAdopt}
                disabled={busy != null}
                className="rounded-lg bg-white px-3 py-1.5 font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-6px_rgba(232,121,249,0.6)] disabled:opacity-50"
              >
                {busy === "adopt" ? "Wird aktiviert …" : saved ? "Aktivieren" : "Übernehmen & aktivieren"}
              </button>
            )}
          </>
        )}
        <span className="text-white/40">
          Max. Rückgang {c.dev.max_dd_r.toLocaleString("de-DE")} R · Profit-Faktor {c.dev.profit_factor?.toLocaleString("de-DE") ?? "–"}
        </span>
      </div>
    </div>
  );
}
