"use client";

import {
  emptySession,
  FEATURE_INFO,
  defaultModule,
  isSweep,
  MARKETS,
  type BreakoutModule,
  type StrategyModule,
  type SweepModule,
  type FeatureFilter,
  type FilterFeature,
  type RiskLimits,
  type SessionRule,
  type StrategySpec,
} from "@/app/components/strategies/types";

const inputClass =
  "w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-sm text-white [color-scheme:dark] placeholder:text-white/30 focus:border-fuchsia-300/60 focus:outline-none focus:ring-2 focus:ring-fuchsia-300/20";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-white/70">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-white/40">{hint}</span>}
    </label>
  );
}

function NumberInput({
  value,
  onChange,
  step = "any",
  allowEmpty = false,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  step?: string;
  allowEmpty?: boolean;
}) {
  return (
    <input
      type="number"
      step={step}
      className={inputClass}
      value={value ?? ""}
      placeholder={allowEmpty ? "leer = aus" : undefined}
      onChange={(e) => {
        const raw = e.target.value;
        onChange(raw === "" ? (allowEmpty ? null : 0) : Number(raw));
      }}
    />
  );
}

function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input type="time" className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} />;
}

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

// Formular für eine StrategySpec. Hält keinen eigenen Zustand – alles läuft über spec/onChange.
export default function StrategyForm({
  spec,
  onChange,
}: {
  spec: StrategySpec;
  onChange: (spec: StrategySpec) => void;
}) {
  const setRisk = (patch: Partial<RiskLimits>) => onChange({ ...spec, risk: { ...spec.risk, ...patch } });

  const setSession = (index: number, patch: Partial<SessionRule>) =>
    onChange({
      ...spec,
      sessions: spec.sessions.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });

  const setModule = (index: number, patch: Partial<BreakoutModule> | Partial<SweepModule>) =>
    setSession(index, { module: { ...spec.sessions[index].module, ...patch } as StrategyModule });

  const filtersOf = (index: number) => spec.sessions[index].filters ?? [];
  const setFilter = (index: number, fi: number, patch: Partial<FeatureFilter>) =>
    setSession(index, { filters: filtersOf(index).map((f, j) => (j === fi ? { ...f, ...patch } : f)) });
  const addFilter = (index: number) =>
    setSession(index, { filters: [...filtersOf(index), { feature: "feat_prev_trend", mode: "skip", min: null, max: -0.5 }] });
  const removeFilter = (index: number, fi: number) =>
    setSession(index, { filters: filtersOf(index).filter((_, j) => j !== fi) });

  const removeSession = (index: number) =>
    onChange({ ...spec, sessions: spec.sessions.filter((_, i) => i !== index) });

  const assumptions = spec.unsupported.filter((u) => u.startsWith("Annahme"));
  const unsupported = spec.unsupported.filter((u) => !u.startsWith("Annahme"));

  return (
    <div className="space-y-5">
      {/* Hinweise der KI */}
      {(assumptions.length > 0 || unsupported.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {assumptions.length > 0 && (
            <div className="rounded-2xl border border-amber-300/30 bg-amber-400/10 p-5">
              <p className="text-sm font-semibold text-amber-100">Annahmen – bitte prüfen</p>
              <ul className="mt-2 space-y-1 text-sm text-amber-100/80">
                {assumptions.map((a) => (
                  <li key={a}>• {a.replace(/^Annahme:\s*/, "")}</li>
                ))}
              </ul>
            </div>
          )}
          {unsupported.length > 0 && (
            <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-5">
              <p className="text-sm font-semibold text-white/90">Noch nicht unterstützt</p>
              <p className="mt-0.5 text-xs text-white/50">Wird im Backtest nicht berücksichtigt.</p>
              <ul className="mt-2 space-y-1 text-sm text-white/70">
                {unsupported.map((u) => (
                  <li key={u}>• {u}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <Card title="Allgemein">
        <Field label="Name der Strategie">
          <input
            className={inputClass}
            value={spec.name}
            placeholder="z. B. GBPUSD Asien-Ausbruch"
            onChange={(e) => onChange({ ...spec, name: e.target.value })}
          />
        </Field>
      </Card>

      <Card title="Risiko-Limits">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Risiko pro Trade (%)" hint="0 – 2">
            <NumberInput value={spec.risk.risk_per_trade_pct} onChange={(v) => setRisk({ risk_per_trade_pct: v ?? 0 })} />
          </Field>
          <Field label="Tagesstopp (%)" hint="0 – 5 (FTMO-Limit)">
            <NumberInput value={spec.risk.daily_stop_pct} onChange={(v) => setRisk({ daily_stop_pct: v ?? 0 })} />
          </Field>
          <Field label="Pause ab Drawdown (%)" hint="0 – 10">
            <NumberInput value={spec.risk.max_drawdown_pause_pct} onChange={(v) => setRisk({ max_drawdown_pause_pct: v ?? 0 })} />
          </Field>
          <Field label="Max. Trades pro Sitzung" hint="1 – 5">
            <NumberInput step="1" value={spec.risk.max_trades_per_session} onChange={(v) => setRisk({ max_trades_per_session: v ?? 0 })} />
          </Field>
        </div>
      </Card>

      {spec.sessions.map((session, i) => (
        <Card
          key={i}
          title={`Sitzung ${i + 1}: ${session.name || "ohne Namen"}`}
          action={
            spec.sessions.length > 1 && (
              <button
                onClick={() => removeSession(i)}
                className="text-xs text-white/50 transition hover:text-red-300"
              >
                Entfernen
              </button>
            )
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Name">
              <input className={inputClass} value={session.name} onChange={(e) => setSession(i, { name: e.target.value })} />
            </Field>
            <Field label="Markt">
              <select
                className={inputClass}
                value={session.symbol}
                onChange={(e) => setSession(i, { symbol: e.target.value as SessionRule["symbol"] })}
              >
                {MARKETS.map((m) => (
                  <option key={m.symbol} value={m.symbol}>{m.label} ({m.symbol})</option>
                ))}
              </select>
            </Field>
            <Field label="Zeitzone">
              <input className={inputClass} value={session.timezone} onChange={(e) => setSession(i, { timezone: e.target.value })} />
            </Field>
          </div>

          <p className="mb-3 mt-6 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">Referenz-Spanne</p>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Start">
              <TimeInput value={session.range_start} onChange={(v) => setSession(i, { range_start: v })} />
            </Field>
            <Field label="Ende">
              <TimeInput value={session.range_end} onChange={(v) => setSession(i, { range_end: v })} />
            </Field>
            <Field label="Min. Breite (Pips)">
              <NumberInput value={session.min_range_pips} onChange={(v) => setSession(i, { min_range_pips: v ?? 0 })} />
            </Field>
            <Field label="Max. Breite (Pips)">
              <NumberInput value={session.max_range_pips} onChange={(v) => setSession(i, { max_range_pips: v ?? 0 })} />
            </Field>
          </div>

          <p className="mb-3 mt-6 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">Einstieg &amp; Ausstieg</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Einstieg ab">
              <TimeInput value={session.entry_start} onChange={(v) => setSession(i, { entry_start: v })} />
            </Field>
            <Field label="Einstieg bis">
              <TimeInput value={session.entry_end} onChange={(v) => setSession(i, { entry_end: v })} />
            </Field>
            <Field label="Alles schließen um">
              <TimeInput value={session.flat_at} onChange={(v) => setSession(i, { flat_at: v })} />
            </Field>
          </div>

          <div className="mb-3 mt-6 flex flex-wrap items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">Baustein</p>
            <div className="flex gap-1 rounded-lg bg-white/5 p-1 text-xs ring-1 ring-white/10">
              {([["breakout", "A1 Ausbruch"], ["sweep", "A2 Sweep-Umkehr"]] as const).map(([type, label]) => {
                const active = (isSweep(session.module) ? "sweep" : "breakout") === type;
                return (
                  <button
                    key={type}
                    onClick={() => !active && setSession(i, { module: defaultModule(type, session.module) })}
                    className={`rounded-md px-2.5 py-1 transition ${active ? "bg-white/15 text-white" : "text-white/55 hover:text-white"}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          {isSweep(session.module) ? (
            <>
              <p className="mb-3 text-[11px] text-white/45">
                Sticht der Kurs im Einstiegsfenster über das Hoch (unter das Tief) und schließt danach wieder in der Spanne,
                wird in die Gegenrichtung eingestiegen. Stop hinter dem Extrem des Sweeps.
              </p>
              <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                <Field label="Sweep mind. (Pips)" hint="über Hoch / unter Tief">
                  <NumberInput value={session.module.sweep_pips} onChange={(v) => setModule(i, { sweep_pips: v ?? 0 })} />
                </Field>
                <Field label="Stop-Puffer (Pips)" hint="hinter dem Extrem">
                  <NumberInput value={session.module.stop_buffer_pips} onChange={(v) => setModule(i, { stop_buffer_pips: v ?? 0 })} />
                </Field>
                <Field label="Max. Stop (Pips)">
                  <NumberInput value={session.module.max_stop_pips} onChange={(v) => setModule(i, { max_stop_pips: v ?? 0 })} />
                </Field>
                <Field label="Ziel (R)">
                  <NumberInput value={session.module.target_r} onChange={(v) => setModule(i, { target_r: v ?? 0 })} />
                </Field>
                <Field label="Breakeven ab (R)" hint="optional">
                  <NumberInput allowEmpty value={session.module.breakeven_at_r} onChange={(v) => setModule(i, { breakeven_at_r: v })} />
                </Field>
              </div>
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
              <Field label="Puffer (Pips)">
                <NumberInput value={session.module.buffer_pips} onChange={(v) => setModule(i, { buffer_pips: v ?? 0 })} />
              </Field>
              <Field label="Stop">
                <select
                  className={inputClass}
                  value={session.module.stop}
                  onChange={(e) => setModule(i, { stop: e.target.value as BreakoutModule["stop"] })}
                >
                  <option value="range_middle">Mitte der Spanne</option>
                  <option value="range_opposite">Andere Seite</option>
                </select>
              </Field>
              <Field label="Max. Stop (Pips)">
                <NumberInput value={session.module.max_stop_pips} onChange={(v) => setModule(i, { max_stop_pips: v ?? 0 })} />
              </Field>
              <Field label="Ziel (R)">
                <NumberInput value={session.module.target_r} onChange={(v) => setModule(i, { target_r: v ?? 0 })} />
              </Field>
              <Field label="Breakeven ab (R)" hint="optional">
                <NumberInput allowEmpty value={session.module.breakeven_at_r} onChange={(v) => setModule(i, { breakeven_at_r: v })} />
              </Field>
            </div>
          )}

          <p className="mb-1 mt-6 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">Filter</p>
          <p className="mb-3 text-[11px] text-white/45">
            Bedingungen, die bei Einstiegsbeginn feststehen – z. B. aus dem Muster-Explorer. Grenzen inklusive, leer = offen.
          </p>
          <div className="space-y-3">
            {filtersOf(i).map((f, fi) => (
              <div key={fi} className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/10">
                <div className="grid gap-3 sm:grid-cols-[2fr_1.4fr_1fr_1fr_auto] sm:items-end">
                  <Field label="Merkmal" hint={FEATURE_INFO[f.feature]?.hint}>
                    <select
                      className={inputClass}
                      value={f.feature}
                      onChange={(e) => setFilter(i, fi, { feature: e.target.value as FilterFeature })}
                    >
                      {(Object.keys(FEATURE_INFO) as FilterFeature[]).map((k) => (
                        <option key={k} value={k}>{FEATURE_INFO[k].short}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Wenn im Bereich">
                    <select
                      className={inputClass}
                      value={f.mode}
                      onChange={(e) => setFilter(i, fi, { mode: e.target.value as FeatureFilter["mode"] })}
                    >
                      <option value="skip">nicht handeln</option>
                      <option value="only">nur dann handeln</option>
                    </select>
                  </Field>
                  <Field label="von (min)">
                    <NumberInput allowEmpty value={f.min} onChange={(v) => setFilter(i, fi, { min: v })} />
                  </Field>
                  <Field label="bis (max)">
                    <NumberInput allowEmpty value={f.max} onChange={(v) => setFilter(i, fi, { max: v })} />
                  </Field>
                  <button onClick={() => removeFilter(i, fi)} className="pb-2 text-xs text-white/50 transition hover:text-red-300">
                    Entfernen
                  </button>
                </div>
                {f.note && <p className="mt-2 text-[11px] text-white/40">{f.note}</p>}
              </div>
            ))}
            <button
              onClick={() => addFilter(i)}
              className="rounded-lg border border-dashed border-white/20 px-3 py-1.5 text-xs text-white/60 transition hover:border-fuchsia-300/50 hover:text-white"
            >
              + Filter
            </button>
          </div>
        </Card>
      ))}

      <button
        onClick={() => onChange({ ...spec, sessions: [...spec.sessions, emptySession()] })}
        className="w-full rounded-2xl border border-dashed border-white/20 py-4 text-sm text-white/60 transition hover:border-fuchsia-300/50 hover:text-white"
      >
        + Weitere Sitzung
      </button>
    </div>
  );
}
