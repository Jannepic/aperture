import type { BacktestInsights, GroupStat } from "@/app/components/backtests/types";

const T_LIMIT = 2; // ab |t| ≈ 2 gilt ein Ø R als auffällig verschieden von 0 (wie im Backend: NOTABLE_T)
const T_SCALE = 4; // Balken reichen von −4 bis +4

const DIMENSIONS: Record<string, string> = {
  weekday: "Wochentag",
  direction: "Richtung",
  stop_pips: "Stop-Größe (Pips)",
  year: "Jahr",
  session: "Sitzung",
};

const fmtR = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2).replace(".", ",")} R`;
const fmtT = (v: number) => v.toFixed(2).replace(".", ",");
const label = (dim: string, l: string) => (dim === "direction" ? (l === "long" ? "Long" : "Short") : l);

// Ein Balken für den t-Wert: Mitte = 0, gestrichelte Linien bei ±2 (= Grenze „auffällig“)
function TBar({ t }: { t: number | null }) {
  if (t == null) return <div className="h-4 flex-1 rounded bg-white/[0.03]" />;
  const clamped = Math.max(-T_SCALE, Math.min(T_SCALE, t));
  const width = (Math.abs(clamped) / T_SCALE) * 50;
  const strong = Math.abs(t) >= T_LIMIT;
  const color = t >= 0 ? (strong ? "bg-emerald-400" : "bg-emerald-400/40") : strong ? "bg-red-400" : "bg-red-400/40";
  const limit = 50 + (T_LIMIT / T_SCALE) * 50;
  return (
    <div className="relative h-4 flex-1 rounded bg-white/[0.04]">
      <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
      <div className="absolute inset-y-0 border-l border-dashed border-white/25" style={{ left: `${100 - limit}%` }} />
      <div className="absolute inset-y-0 border-l border-dashed border-white/25" style={{ left: `${limit}%` }} />
      <div
        className={`absolute inset-y-0.5 rounded-sm ${color}`}
        style={t >= 0 ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }}
      />
    </div>
  );
}

function Rows({ dim, groups }: { dim: string; groups: GroupStat[] }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">{DIMENSIONS[dim]}</p>
      <div className="space-y-1.5">
        {groups.map((g) => (
          <div
            key={g.label}
            className={`flex items-center gap-2 text-xs ${g.reliable ? "" : "opacity-45"}`}
            title={g.reliable ? undefined : `Nur ${g.n} Trades – zu wenig für eine Aussage`}
          >
            <span className="w-14 shrink-0 text-white/70">{label(dim, g.label)}</span>
            <TBar t={g.t_stat} />
            <span className="w-12 shrink-0 text-right tabular-nums text-white/80">{g.t_stat == null ? "–" : fmtT(g.t_stat)}</span>
            <span className={`w-16 shrink-0 text-right tabular-nums ${g.avg_r >= 0 ? "text-emerald-300" : "text-red-300"}`}>
              {fmtR(g.avg_r)}
            </span>
            <span className="w-12 shrink-0 text-right text-white/40">{g.n}×</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// „Ist das Zufall?“ – zeigt pro Gruppe, wie deutlich das Ø-Ergebnis von 0 abweicht (t-Wert aus dem Backend)
export default function SignificanceCard({ insights }: { insights: BacktestInsights }) {
  const o = insights.overall;
  const t = o.t_stat;
  const expectedByChance = insights.groups_tested * 0.05;
  const found = insights.notable.length;

  const verdict =
    t == null
      ? { tone: "text-white/80", text: "Zu wenige Trades für eine Aussage." }
      : t <= -T_LIMIT
        ? { tone: "text-red-200", text: "Der Verlust ist sehr wahrscheinlich kein Pech – die Regel hat in diesem Zeitraum einen negativen Erwartungswert." }
        : t >= T_LIMIT
          ? { tone: "text-emerald-200", text: "Der Gewinn ist sehr wahrscheinlich kein Glück – die Regel hatte in diesem Zeitraum einen positiven Erwartungswert. Ob das so bleibt, zeigt erst ein anderer Zeitraum oder ein Vorwärtstest." }
          : { tone: "text-white/80", text: "Das Ergebnis ist nicht von Zufall zu unterscheiden – weder ein klarer Vorteil noch ein klarer Nachteil." };

  const dims: { dim: string; groups: GroupStat[] }[] = [
    { dim: "weekday", groups: insights.by_weekday },
    { dim: "direction", groups: insights.by_direction },
    { dim: "stop_pips", groups: insights.by_stop_pips },
    { dim: "year", groups: insights.by_year },
  ];
  if (insights.by_session.length > 1) dims.push({ dim: "session", groups: insights.by_session });

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
      <h3 className="font-semibold">Ist das Zufall?</h3>
      <p className="mt-1 text-xs text-white/50">
        t-Wert = Ø Ergebnis geteilt durch seine Unsicherheit. Ab |t| ≈ 2 (gestrichelte Linien) ist ein Unterschied zu 0
        auffällig, darunter kann er gut Zufall sein. Blasse Zeilen: weniger als 30 Trades.
      </p>

      {/* Gesamturteil */}
      <div className="mt-4 rounded-xl bg-white/[0.04] px-4 py-3 ring-1 ring-white/10">
        <p className="text-sm">
          <span className="text-white/60">Alle {o.n.toLocaleString("de-DE")} Trades:</span>{" "}
          <span className={o.avg_r >= 0 ? "font-medium text-emerald-300" : "font-medium text-red-300"}>{fmtR(o.avg_r)}</span>
          <span className="text-white/60"> pro Trade · t = {t == null ? "–" : fmtT(t)}</span>
        </p>
        <p className={`mt-1 text-sm ${verdict.tone}`}>{verdict.text}</p>
        <p className="mt-2 text-xs text-white/50">
          Längste Verlustserie {insights.longest_losing_streak} Trades · Max. Rückgang {insights.max_drawdown_r.toLocaleString("de-DE")} R ·
          Jahre im Plus: {insights.profitable_years}
        </p>
      </div>

      {/* Auffällige Gruppen + Warnung vor Mehrfachtests */}
      <div className="mt-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/60">Auffällige Gruppen</p>
        {found === 0 ? (
          <p className="text-sm text-white/60">Keine Gruppe weicht auffällig ab.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {insights.notable.map((g) => (
              <span
                key={`${g.dimension}-${g.label}`}
                className={`rounded-lg px-2.5 py-1 text-xs ring-1 ${g.avg_r >= 0 ? "bg-emerald-400/10 text-emerald-200 ring-emerald-300/30" : "bg-red-400/10 text-red-200 ring-red-300/30"}`}
              >
                {DIMENSIONS[g.dimension] ?? g.dimension}: <span className="font-semibold">{label(g.dimension, g.label)}</span>{" "}
                {fmtR(g.avg_r)} · t {fmtT(g.t_stat)} · {g.n}×
              </span>
            ))}
          </div>
        )}
        <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/10 px-4 py-2.5 text-xs leading-relaxed text-amber-100/90">
          ⚠ {insights.groups_tested} Gruppen verglichen – rein zufällig wären etwa {expectedByChance.toFixed(1).replace(".", ",")}{" "}
          „auffällige“ zu erwarten, gefunden: {found}.{" "}
          {found <= Math.ceil(expectedByChance)
            ? "Das ist nicht mehr als Zufall erwarten lässt – also Hinweise, keine Regeln."
            : "Mehr als Zufall erwarten lässt – trotzdem erst auf einem anderen Zeitraum bestätigen."}
        </p>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        {dims.map(({ dim, groups }) => (
          <Rows key={dim} dim={dim} groups={groups} />
        ))}
      </div>
    </section>
  );
}
