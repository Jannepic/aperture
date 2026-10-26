"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

const card = "rounded-2xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl";

type ActiveData = {
  user_id: string;
  strategy_id: string;
  activated_at: string;
  account_size: number;
  state: Record<string, unknown>;
  strategies: {
    id: string;
    name: string;
    spec: Record<string, unknown>;
    created_at: string;
  };
};

type Strategy = {
  id: string;
  name: string;
  spec: Record<string, unknown>;
  created_at: string;
};

type ArchiveEntry = {
  id: string;
  strategy_id: string;
  activated_at: string;
  deactivated_at: string;
  account_size: number;
  final_state: Record<string, unknown>;
  strategies: { name: string; spec: Record<string, unknown> };
};

function daysSince(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  return Math.floor(diff / 86_400_000);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className={card}>
      <p className="text-sm text-white/60">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-2 text-xs text-white/40">{hint}</p>}
    </div>
  );
}

// ── Zustand: Aktive Strategie vorhanden ──────────────────────

function ActiveView({ data, onReset }: { data: ActiveData; onReset: () => void }) {
  const strat = data.strategies;
  const spec = strat.spec as { sessions?: { symbol?: string; name?: string; module?: { type?: string } }[] };
  const sessions = spec.sessions ?? [];
  const days = daysSince(data.activated_at);
  const [resetting, setResetting] = useState(false);

  async function handleReset() {
    if (!confirm("Aktive Strategie archivieren und deaktivieren?")) return;
    setResetting(true);
    const res = await apiFetch("/system/reset", { method: "POST" });
    if (res.ok) onReset();
    else setResetting(false);
  }

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{strat.name}</h1>
      <p className="mt-2 text-white/60">
        Aktiv seit {formatDate(data.activated_at)} · {days} {days === 1 ? "Tag" : "Tage"}
      </p>

      <section className="mt-8 grid gap-5 sm:grid-cols-3">
        <Tile
          label="Kontogröße"
          value={`${data.account_size.toLocaleString("de-DE")} €`}
          hint="Simuliertes Konto"
        />
        <Tile
          label="Sitzungen"
          value={String(sessions.length)}
          hint={sessions.map((s) => `${s.name ?? s.symbol} (${s.module?.type ?? "–"})`).join(", ")}
        />
        <Tile
          label="Märkte"
          value={[...new Set(sessions.map((s) => s.symbol))].join(", ") || "–"}
        />
      </section>

      {/* Quick-Links */}
      <section className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <QuickLink href="/backtests" label="Backtest" desc="Historische Performance testen" />
        <QuickLink href="/evolve" label="Evolution" desc="Strategie verbessern lassen" />
        <QuickLink href="/patterns" label="Muster" desc="Unter welchen Bedingungen läuft es?" />
        <QuickLink href="/search" label="Suche" desc="Neue Strategie-Ideen finden" />
      </section>

      <div className="mt-8 flex gap-4">
        <Link
          href="/strategies"
          className="rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)]"
        >
          Strategie wechseln
        </Link>
        <button
          onClick={handleReset}
          disabled={resetting}
          className="rounded-xl border border-white/20 px-5 py-2.5 text-sm text-white/70 transition hover:border-white/40 hover:text-white disabled:opacity-50"
        >
          {resetting ? "Wird archiviert …" : "Deaktivieren"}
        </button>
      </div>
    </>
  );
}

function QuickLink({ href, label, desc }: { href: string; label: string; desc: string }) {
  return (
    <Link href={href} className={`${card} group transition hover:border-fuchsia-400/30`}>
      <p className="font-medium group-hover:text-fuchsia-300">{label}</p>
      <p className="mt-1 text-xs text-white/50">{desc}</p>
    </Link>
  );
}

// ── Zustand: Keine aktive Strategie ──────────────────────────

type OnboardingStep = "choose" | "create" | "parsed";

function OnboardingView({ onActivated }: { onActivated: () => void }) {
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<OnboardingStep>("choose");
  const [docText, setDocText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parsedSpec, setParsedSpec] = useState<Record<string, unknown> | null>(null);
  const [parsedName, setParsedName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch("/strategies")
      .then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); })
      .then(setStrategies)
      .catch(() => setStrategies([]))
      .finally(() => setLoading(false));
  }, []);

  async function activate(id: string) {
    setActivating(id);
    setError(null);
    try {
      const res = await apiFetch("/system/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ strategy_id: id }),
      });
      if (res.ok) { onActivated(); return; }
      const body = await res.text();
      setError(`Fehler ${res.status}: ${body}`);
    } catch (e) {
      setError(`Netzwerkfehler: ${e instanceof Error ? e.message : e}`);
    }
    setActivating(null);
  }

  async function handleParse() {
    setParsing(true);
    setError(null);
    try {
      const res = await apiFetch("/strategies/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document: docText }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(typeof body?.detail === "string" ? body.detail : `Fehler ${res.status}`);
        return;
      }
      const spec = await res.json();
      setParsedSpec(spec);
      setParsedName(spec.name ?? "Neue Strategie");
      setStep("parsed");
    } catch {
      setError("Backend nicht erreichbar.");
    } finally {
      setParsing(false);
    }
  }

  async function saveAndActivate() {
    if (!parsedSpec) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch("/strategies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spec: parsedSpec, source_text: docText || null }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(typeof body?.detail === "string" ? body.detail : `Fehler ${res.status}`);
        return;
      }
      const saved = await res.json();
      await activate(saved.id);
    } catch {
      setError("Backend nicht erreichbar.");
    } finally {
      setSaving(false);
    }
  }

  const sessions = parsedSpec
    ? ((parsedSpec as { sessions?: { name?: string; symbol?: string; module?: { type?: string } }[] }).sessions ?? [])
    : [];

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Willkommen bei Aperture</h1>
      <p className="mt-2 max-w-lg text-white/60">
        Beschreib deine Strategie oder wähle eine bestehende – das gesamte System baut darauf auf.
      </p>

      {error && (
        <p className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}

      {/* Strategie erstellen */}
      {(step === "create" || step === "parsed") && (
        <section className="mt-8 space-y-5">
          <div className={`${card} border-fuchsia-300/20`}>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Strategie beschreiben</h2>
              <button onClick={() => { setStep("choose"); setError(null); }} className="text-xs text-white/40 hover:text-white/70">
                ← zurück
              </button>
            </div>
            <textarea
              value={docText}
              onChange={(e) => setDocText(e.target.value)}
              rows={6}
              placeholder="z. B. GBPUSD Ausbruch aus der Asien-Spanne 01:00–08:59. Einstieg 09:00–10:30, 2 Pips Buffer. Stop Mitte der Spanne, max 35 Pips. Ziel 1,5 R. Breakeven bei 1 R …"
              className="mt-4 w-full resize-y rounded-xl border border-white/15 bg-black/20 p-4 text-sm leading-relaxed text-white placeholder:text-white/30 focus:border-fuchsia-300/60 focus:outline-none"
            />
            <button
              onClick={handleParse}
              disabled={parsing || docText.trim().length < 20}
              className="mt-4 rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)] disabled:opacity-50"
            >
              {parsing ? "KI liest …" : "Mit KI analysieren"}
            </button>
            {parsing && <p className="mt-2 animate-pulse text-xs text-fuchsia-100/80">Dauert meist 10–30 Sekunden.</p>}
          </div>

          {step === "parsed" && parsedSpec && (
            <div className={`${card} border-emerald-300/20`}>
              <h2 className="font-semibold">Erkannte Strategie</h2>
              <p className="mt-2 text-lg font-medium">{parsedName}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {sessions.map((s, i) => (
                  <div key={i} className="rounded-xl bg-white/[0.04] p-3 ring-1 ring-white/10">
                    <p className="text-sm font-medium">{s.name ?? `Sitzung ${i + 1}`}</p>
                    <p className="text-xs text-white/50">{s.symbol} · {s.module?.type ?? "–"}</p>
                  </div>
                ))}
              </div>
              {(parsedSpec as { unsupported?: string[] }).unsupported?.length ? (
                <p className="mt-3 text-xs text-amber-200">
                  Nicht erkannt: {((parsedSpec as { unsupported?: string[] }).unsupported ?? []).join(", ")}
                </p>
              ) : null}
              <div className="mt-5 flex gap-3">
                <button
                  onClick={saveAndActivate}
                  disabled={saving}
                  className="rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)] disabled:opacity-50"
                >
                  {saving ? "Speichere & aktiviere …" : "Speichern & aktivieren"}
                </button>
                <Link
                  href="/strategies"
                  className="rounded-xl border border-white/20 px-5 py-2.5 text-sm text-white/70 transition hover:border-white/40 hover:text-white"
                >
                  Im Detail bearbeiten
                </Link>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Bestehende Strategien oder Erstellen-Button */}
      {step === "choose" && (
        <div className="mt-8 space-y-6">
          <button
            onClick={() => setStep("create")}
            className={`${card} w-full border-dashed border-fuchsia-400/30 text-left transition hover:border-fuchsia-400/50`}
          >
            <p className="font-medium">Neue Strategie erstellen</p>
            <p className="mt-1 text-sm text-white/50">
              Beschreib deine Trading-Idee in eigenen Worten – die KI macht daraus eine testbare Strategie.
            </p>
          </button>

          {loading ? (
            <p className="text-white/40">Lade Strategien …</p>
          ) : strategies.length > 0 && (
            <>
              <p className="text-sm text-white/50">Oder eine bestehende Strategie aktivieren:</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {strategies.map((s) => {
                  const spec = s.spec as { sessions?: { symbol?: string; name?: string }[] };
                  const symbols = [...new Set((spec.sessions ?? []).map((se) => se.symbol))].join(", ");
                  return (
                    <div key={s.id} className={`${card} flex flex-col justify-between`}>
                      <div>
                        <p className="font-medium">{s.name}</p>
                        <p className="mt-1 text-xs text-white/50">
                          {symbols || "–"} · {formatDate(s.created_at)}
                        </p>
                      </div>
                      <button
                        onClick={() => activate(s.id)}
                        disabled={activating !== null}
                        className="mt-4 self-start rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)] disabled:opacity-50"
                      >
                        {activating === s.id ? "Wird aktiviert …" : "Aktivieren"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

// ── Archiv ───────────────────────────────────────────────────

function ArchiveSection() {
  const [archive, setArchive] = useState<ArchiveEntry[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    apiFetch("/system/archive")
      .then((r) => r.json())
      .then(setArchive);
  }, [open]);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-10 text-sm text-white/40 transition hover:text-white/70"
      >
        Archiv anzeigen ↓
      </button>
    );
  }

  if (archive.length === 0) {
    return <p className="mt-10 text-sm text-white/40">Noch keine archivierten Strategien.</p>;
  }

  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Archiv</h2>
      <div className="mt-4 space-y-3">
        {archive.map((a) => (
          <div key={a.id} className={`${card} py-4`}>
            <div className="flex items-center justify-between">
              <p className="font-medium">{a.strategies.name}</p>
              <p className="text-xs text-white/40">
                {formatDate(a.activated_at)} – {formatDate(a.deactivated_at)}
              </p>
            </div>
            <p className="mt-1 text-xs text-white/50">
              Kontogröße: {a.account_size.toLocaleString("de-DE")} €
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ── Haupt-Component ──────────────────────────────────────────

export default function Dashboard({ firstName }: { firstName?: string }) {
  const [active, setActive] = useState<ActiveData | null | undefined>(undefined);

  function loadStatus() {
    setActive(undefined);
    apiFetch("/system/status")
      .then((r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((data) => setActive(data ?? null))
      .catch(() => setActive(null));
  }

  useEffect(() => { loadStatus(); }, []);

  if (active === undefined) {
    return <p className="text-white/40">Lade System-Status …</p>;
  }

  return (
    <>
      {active ? (
        <ActiveView data={active} onReset={loadStatus} />
      ) : (
        <>
          {firstName && (
            <p className="mb-2 text-white/40">Hallo{firstName ? `, ${firstName}` : ""}</p>
          )}
          <OnboardingView onActivated={loadStatus} />
        </>
      )}
      <ArchiveSection />
    </>
  );
}
