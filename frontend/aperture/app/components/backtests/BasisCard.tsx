import type { BacktestRun } from "@/app/components/backtests/types";
import { describeFilter, isSweep, type StrategySpec } from "@/app/components/strategies/types";

const hhmm = (t: string) => t.slice(0, 5);
const CHALLENGE_LABEL = { ftmo_2step: "FTMO 2-Step", ftmo_1step: "FTMO 1-Step" } as const;

function Block({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">{title}</p>
      <ul className="mt-2 space-y-1.5 text-sm text-white/75">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="text-white/30">•</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Macht transparent, WORAUF der Test beruht: Daten, Regeln, Annahmen
export default function BasisCard({ run, spec }: { run: BacktestRun; spec?: StrategySpec }) {
  const { settings, summary } = run;
  const symbols = spec ? [...new Set(spec.sessions.map((s) => s.symbol))].join(", ") : "–";

  const data = [
    `Kursdaten: HistData.com, ${symbols}, 1-Minuten-Kerzen zu 5-Minuten-Kerzen zusammengefasst`,
    `Zeitraum: ${summary.period.from}–${summary.period.to} (${settings.years.length} Jahre)`,
    `Uhrzeiten in der Zeitzone der Strategie (${spec?.sessions[0]?.timezone ?? "Europe/Berlin"}), inkl. Sommer-/Winterzeit`,
  ];

  const rules = spec
    ? spec.sessions.flatMap((s) => {
        const m = s.module;
        return [
          `${s.name} (${s.symbol}): Referenz-Spanne ${hhmm(s.range_start)}–${hhmm(s.range_end)}, gehandelt nur bei ${s.min_range_pips}–${s.max_range_pips} Pips Breite`,
          ...(isSweep(m)
            ? [
                `A2 Sweep-Umkehr ${hhmm(s.entry_start)}–${hhmm(s.entry_end)}: Kurs sticht mind. ${m.sweep_pips} Pips über das Hoch (unter das Tief), danach schließt eine 5-Min-Kerze wieder in der Spanne → Short (Long) zum Schlusskurs`,
                `Stop ${m.stop_buffer_pips} Pips hinter dem Extrem des Sweeps (max. ${m.max_stop_pips} Pips, sonst kein Trade), Ziel ${m.target_r} R` +
                  (m.breakeven_at_r ? `, Stop auf Einstand ab +${m.breakeven_at_r} R` : ""),
              ]
            : [
                `Einstieg ${hhmm(s.entry_start)}–${hhmm(s.entry_end)}: erste 5-Min-Kerze, die ${m.buffer_pips} Pips über dem Hoch (Long) bzw. unter dem Tief (Short) schließt`,
                `Stop ${m.stop === "range_middle" ? "in der Mitte der Spanne" : "an der anderen Seite der Spanne"} (max. ${m.max_stop_pips} Pips, sonst kein Trade), Ziel ${m.target_r} R` +
                  (m.breakeven_at_r ? `, Stop auf Einstand ab +${m.breakeven_at_r} R` : ""),
              ]),
          `Spätestens ${hhmm(s.flat_at)} wird geschlossen`,
          ...(s.filters ?? []).map((f) => `Filter: ${describeFilter(f)}`),
        ];
      })
    : ["Strategie nicht mehr vorhanden"];

  const assumptions = [
    "Einstieg erst zum Schlusskurs der Ausbruchs-Kerze – kein Blick in die Zukunft",
    "Berührt eine Kerze Stop und Ziel, wird der Stop angenommen (pessimistisch)",
    "Öffnet eine Kerze jenseits des Stops (Kurslücke), wird zum schlechteren Eröffnungskurs geschlossen",
    settings.cost_pips == null
      ? "Kosten: Standard je Markt – Devisen 1 Pip, Indizes/Metalle ein fester Anteil vom Kurs (Spread wächst mit dem Preis)"
      : `Kosten: ${settings.cost_pips} Einheiten pro Trade für Spread und Kommission`,
    spec
      ? `Risiko ${spec.risk.risk_per_trade_pct} % vom aktuellen Kontostand, Tagesstopp ${spec.risk.daily_stop_pct} %, Pause ab ${spec.risk.max_drawdown_pause_pct} % unter Startkapital`
      : "Risiko-Limits der Strategie",
    `Startkapital ${settings.start_balance.toLocaleString("de-DE")} $` +
      (settings.challenge ? ` · Challenge: ${CHALLENGE_LABEL[settings.challenge]}, jeden Monat neu gestartet` : " · ohne Prop-Firm-Challenge"),
    "Kein LLM im Backtest – das würde historische Kursverläufe „kennen“ (Lookahead Bias)",
  ];

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
      <h3 className="font-semibold">Grundlage dieses Tests</h3>
      <p className="mt-1 text-xs text-white/50">Worauf die Zahlen unten beruhen – damit du sie einordnen kannst.</p>
      <div className="mt-5 grid gap-6 lg:grid-cols-3">
        <Block title="Daten" items={data} />
        <Block title="Regeln" items={rules} />
        <Block title="Annahmen" items={assumptions} />
      </div>
    </section>
  );
}
