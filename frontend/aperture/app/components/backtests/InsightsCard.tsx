import type { BacktestTrade } from "@/app/components/backtests/types";

type Group = { label: string; n: number; avg: number; total: number };

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const EXITS: Record<string, string> = { target: "Ziel", stop: "Stop", breakeven: "Einstand", time: "Zeit (flat)" };

function groupBy(trades: BacktestTrade[], key: (t: BacktestTrade) => string, order: string[]): Group[] {
  const map = new Map<string, number[]>();
  for (const t of trades) {
    const k = key(t);
    map.set(k, [...(map.get(k) ?? []), t.r]);
  }
  return order
    .filter((label) => map.has(label))
    .map((label) => {
      const rs = map.get(label)!;
      const total = rs.reduce((a, b) => a + b, 0);
      return { label, n: rs.length, avg: total / rs.length, total };
    });
}

function Bars({ title, groups, showShare }: { title: string; groups: Group[]; showShare?: number }) {
  const maxAbs = Math.max(0.05, ...groups.map((g) => Math.abs(g.avg)));
  return (
    <div>
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">{title}</p>
      <div className="space-y-1.5">
        {groups.map((g) => {
          const width = (Math.abs(g.avg) / maxAbs) * 50;
          return (
            <div key={g.label} className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 text-white/70">{g.label}</span>
              {/* Balken links (negativ) / rechts (positiv) von der Mitte */}
              <div className="relative h-4 flex-1 rounded bg-white/[0.04]">
                <div className="absolute inset-y-0 left-1/2 w-px bg-white/20" />
                <div
                  className={`absolute inset-y-0.5 rounded-sm ${g.avg >= 0 ? "bg-emerald-400/70" : "bg-red-400/70"}`}
                  style={g.avg >= 0 ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }}
                />
              </div>
              <span className={`w-16 shrink-0 text-right font-medium ${g.avg >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                {g.avg >= 0 ? "+" : ""}
                {g.avg.toFixed(2)} R
              </span>
              <span className="w-14 shrink-0 text-right text-white/40">
                {showShare ? `${Math.round((g.n / showShare) * 100)} %` : `${g.n}×`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// „Wann funktioniert die Strategie (nicht)?“ – Ø Ergebnis pro Gruppe
export default function InsightsCard({ trades }: { trades: BacktestTrade[] }) {
  const day = (t: BacktestTrade) => WEEKDAYS[new Date(`${t.date}T12:00:00`).getDay()];
  const month = (t: BacktestTrade) => MONTHS[Number(t.date.slice(5, 7)) - 1];

  const byWeekday = groupBy(trades, day, ["Mo", "Di", "Mi", "Do", "Fr"]);
  const byMonth = groupBy(trades, month, MONTHS);
  const byDirection = groupBy(trades, (t) => (t.direction === "long" ? "Long" : "Short"), ["Long", "Short"]);
  const byExit = groupBy(trades, (t) => EXITS[t.exit_reason], Object.values(EXITS));
  const byYear = groupBy(
    trades,
    (t) => t.date.slice(0, 4),
    [...new Set(trades.map((t) => t.date.slice(0, 4)))].sort(),
  );

  const best = [...byWeekday, ...byMonth].filter((g) => g.n >= 30).sort((a, b) => b.avg - a.avg)[0];
  const worst = [...byWeekday, ...byMonth].filter((g) => g.n >= 30).sort((a, b) => a.avg - b.avg)[0];

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
      <h3 className="font-semibold">Auswertung: Wann funktioniert die Strategie?</h3>
      <p className="mt-1 text-xs text-white/50">Durchschnittliches Ergebnis pro Trade (nach Kosten), aufgeteilt nach Gruppen.</p>

      {best && worst && (
        <p className="mt-4 rounded-xl bg-white/[0.04] px-4 py-3 text-sm text-white/80 ring-1 ring-white/10">
          Am besten: <span className="font-medium text-emerald-300">{best.label}</span> ({best.avg >= 0 ? "+" : ""}
          {best.avg.toFixed(2)} R, {best.n} Trades) · Am schwächsten:{" "}
          <span className="font-medium text-red-300">{worst.label}</span> ({worst.avg.toFixed(2)} R, {worst.n} Trades)
        </p>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <Bars title="Nach Wochentag" groups={byWeekday} />
        <Bars title="Nach Richtung" groups={byDirection} />
        <Bars title="Nach Monat" groups={byMonth} />
        <div className="space-y-8">
          <Bars title="Nach Ausstieg (Anteil)" groups={byExit} showShare={trades.length} />
          <Bars title="Nach Jahr" groups={byYear} />
        </div>
      </div>

      <p className="mt-6 rounded-xl border border-amber-300/25 bg-amber-400/10 px-4 py-3 text-xs leading-relaxed text-amber-100/90">
        ⚠ Das sind Hinweise, keine Beweise. Wer im Nachhinein nur die „guten“ Wochentage oder Monate auswählt, passt die
        Strategie an Zufall an (Overfitting). Eine Regel wie „nur dienstags“ sollte erst auf einem anderen Zeitraum oder
        im Vorwärtstest bestätigt werden, bevor man ihr vertraut.
      </p>
    </section>
  );
}
