"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import StrategyForm from "@/app/components/strategies/StrategyForm";
import {
  emptySpec,
  normalizeSpec,
  type StoredStrategy,
  type StrategySpec,
} from "@/app/components/strategies/types";

// Morgensitzung der Referenz-Strategie (PDF) als Vorlage zum schnellen Ausprobieren
const TEMPLATE: StrategySpec = {
  name: "FTMO GBPUSD Morgen – Asien-Ausbruch",
  risk: { risk_per_trade_pct: 0.5, daily_stop_pct: 1.5, max_drawdown_pause_pct: 6, max_trades_per_session: 1 },
  sessions: [
    {
      name: "Morgen",
      symbol: "GBPUSD",
      timezone: "Europe/Berlin",
      range_start: "01:00",
      range_end: "08:59",
      min_range_pips: 15,
      max_range_pips: 60,
      entry_start: "09:00",
      entry_end: "10:30",
      flat_at: "11:30",
      module: { type: "breakout", buffer_pips: 2, stop: "range_middle", max_stop_pips: 35, target_r: 1.5, breakeven_at_r: 1 },
    },
  ],
  unsupported: [],
};

type ValidationDetail = { loc?: (string | number)[]; msg?: string };

// Macht aus einer FastAPI-Fehlerantwort eine lesbare Meldung
async function readError(res: Response): Promise<string> {
  try {
    const body: { detail?: string | ValidationDetail[] } = await res.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((d) => {
          const where = (d.loc ?? []).filter((p) => p !== "body" && p !== "spec").join(" → ");
          return where ? `${where}: ${d.msg}` : `${d.msg}`;
        })
        .join("\n");
    }
  } catch {
    // keine JSON-Antwort
  }
  if (res.status === 500) return "Serverfehler – siehe Backend-Terminal.";
  return `Fehler ${res.status}`;
}

async function fetchStrategies(): Promise<StoredStrategy[] | null> {
  try {
    const res = await apiFetch("/strategies");
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const buttonPrimary =
  "rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.5)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60";
const buttonSecondary =
  "rounded-xl bg-white/10 px-4 py-2.5 text-sm text-white ring-1 ring-white/15 transition hover:bg-white/15 disabled:opacity-60";

export default function StrategyWorkbench() {
  const [documentText, setDocumentText] = useState("");
  const [spec, setSpec] = useState<StrategySpec | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [strategies, setStrategies] = useState<StoredStrategy[]>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const fileInput = useRef<HTMLInputElement>(null);

  function applyList(list: StoredStrategy[] | null) {
    if (list) {
      setStrategies(list);
      setListState("ready");
    } else {
      setListState("error");
    }
  }

  async function loadStrategies() {
    applyList(await fetchStrategies());
  }

  // Liste einmal beim Öffnen laden
  useEffect(() => {
    let cancelled = false;
    fetchStrategies().then((list) => {
      if (!cancelled) applyList(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleParse() {
    setParsing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch("/strategies/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document: documentText }),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      setSpec(normalizeSpec(await res.json()));
      setNotice("Die KI hat das Formular ausgefüllt. Bitte prüfen und ggf. korrigieren.");
    } catch {
      setError("Backend nicht erreichbar.");
    } finally {
      setParsing(false);
    }
  }

  async function handleSave() {
    if (!spec) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch("/strategies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spec, source_text: documentText || null }),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      setNotice("Gespeichert ✓");
      await loadStrategies();
    } catch {
      setError("Backend nicht erreichbar.");
    } finally {
      setSaving(false);
    }
  }

  async function handleFile(file: File) {
    setDocumentText(await file.text());
  }

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(s: StoredStrategy) {
    setDeletingId(s.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/strategies/${s.id}`, { method: "DELETE" });
      if (!res.ok) {
        setError(
          res.status === 405
            ? "Löschen ist im Backend noch nicht eingebaut (Endpoint DELETE /strategies/{id} fehlt)."
            : await readError(res),
        );
        return;
      }
      setStrategies((prev) => prev.filter((x) => x.id !== s.id));
      setNotice(`„${s.name}“ gelöscht – inklusive aller Backtest-Läufe dieser Strategie.`);
    } catch {
      setError("Backend nicht erreichbar.");
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  }

  function openStored(s: StoredStrategy) {
    setSpec(normalizeSpec(s.spec));
    setDocumentText(s.source_text ?? "");
    setError(null);
    setNotice(`„${s.name}“ geladen. Speichern legt eine neue Version an.`);
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Strategien</h1>
      <p className="mt-2 max-w-2xl text-white/60">
        Beschreib deine Strategie in eigenen Worten oder füg dein Strategie-Dokument ein. Die KI übersetzt sie in
        Aperture-Bausteine – du prüfst das Ergebnis und speicherst es.
      </p>

      <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          {/* Schritt 1: Text */}
          <section className="rounded-2xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/15 to-violet-600/10 p-6 backdrop-blur-xl">
            <div className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-sm font-semibold">1</span>
              <h2 className="font-semibold">Strategie beschreiben</h2>
            </div>
            <textarea
              value={documentText}
              onChange={(e) => setDocumentText(e.target.value)}
              rows={8}
              placeholder="z. B. GBPUSD Ausbruch. Asien-Spanne 01:00 bis 08:59, nur bei 15 bis 60 Pips. Einstieg 09:00 bis 10:30, 2 Pips über Hoch oder unter Tief. Stop Mitte der Spanne, max. 35 Pips. Ziel 1,5 R …"
              className="mt-4 w-full resize-y rounded-xl border border-white/15 bg-black/20 p-4 text-sm leading-relaxed text-white placeholder:text-white/30 focus:border-fuchsia-300/60 focus:outline-none focus:ring-2 focus:ring-fuchsia-300/20"
            />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button onClick={handleParse} disabled={parsing || documentText.trim().length < 20} className={buttonPrimary}>
                {parsing ? "KI liest die Strategie …" : "Mit KI analysieren"}
              </button>
              <button onClick={() => fileInput.current?.click()} className={buttonSecondary}>
                Textdatei laden
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".txt,.md"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
              />
              <span className="mx-1 hidden h-5 w-px bg-white/15 sm:block" />
              <button
                onClick={() => {
                  setSpec(TEMPLATE);
                  setNotice("Vorlage geladen: Morgensitzung der Referenz-Strategie.");
                  setError(null);
                }}
                className="text-sm text-white/60 transition hover:text-white"
              >
                Vorlage laden
              </button>
              <button
                onClick={() => {
                  setSpec(emptySpec());
                  setNotice(null);
                  setError(null);
                }}
                className="text-sm text-white/60 transition hover:text-white"
              >
                Leer beginnen
              </button>
            </div>
            {parsing && (
              <p className="mt-3 animate-pulse text-xs text-fuchsia-100/80">Das dauert meist 10–30 Sekunden.</p>
            )}
          </section>

          {/* Meldungen */}
          {error && (
            <div className="whitespace-pre-line rounded-2xl border border-red-300/30 bg-red-500/15 px-5 py-4 text-sm text-red-100">
              {error}
            </div>
          )}
          {notice && !error && (
            <div className="rounded-2xl border border-emerald-300/30 bg-emerald-500/10 px-5 py-4 text-sm text-emerald-100">
              {notice}
            </div>
          )}

          {/* Schritt 2: prüfen + speichern */}
          {spec && (
            <section>
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-sm font-semibold">2</span>
                <h2 className="font-semibold">Prüfen &amp; anpassen</h2>
              </div>
              <StrategyForm spec={spec} onChange={setSpec} />

              <div className="sticky bottom-4 mt-6 flex items-center justify-between gap-4 rounded-2xl border border-white/15 bg-[#2a0048]/90 px-5 py-4 shadow-2xl backdrop-blur-xl">
                <p className="text-sm text-white/60">Das Backend prüft alle Werte beim Speichern noch einmal.</p>
                <button onClick={handleSave} disabled={saving} className={buttonPrimary}>
                  {saving ? "Speichere …" : "Strategie speichern"}
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Gespeicherte Strategien */}
        <aside className="h-fit rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-xl lg:sticky lg:top-6">
          <h2 className="font-semibold">Meine Strategien</h2>
          {listState === "loading" && <p className="mt-4 animate-pulse text-sm text-white/50">Lade …</p>}
          {listState === "error" && (
            <p className="mt-4 text-sm text-red-200">
              Konnte nicht geladen werden. Läuft das Backend und gibt es die Tabelle <code>strategies</code>?
            </p>
          )}
          {listState === "ready" && strategies.length === 0 && (
            <p className="mt-4 text-sm text-white/50">Noch keine gespeichert.</p>
          )}
          <ul className="mt-4 space-y-2">
            {strategies.map((s) => (
              <li key={s.id} className="group relative">
                <button
                  onClick={() => openStored(s)}
                  className="w-full rounded-xl bg-white/[0.04] py-3 pl-4 pr-10 text-left ring-1 ring-white/10 transition hover:bg-white/10"
                >
                  <p className="truncate text-sm font-medium">{s.name}</p>
                  <p className="mt-0.5 text-xs text-white/50">
                    {s.spec.sessions.length} Sitzung{s.spec.sessions.length === 1 ? "" : "en"} ·{" "}
                    {new Date(s.created_at).toLocaleDateString("de-DE")}
                  </p>
                </button>

                {/* Löschen: erst Papierkorb, dann Bestätigung direkt in der Zeile */}
                {confirmDeleteId === s.id ? (
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-100 ring-1 ring-red-300/30">
                    <span>Wirklich löschen? Backtests werden mitgelöscht.</span>
                    <span className="flex shrink-0 gap-1.5">
                      <button
                        onClick={() => handleDelete(s)}
                        disabled={deletingId === s.id}
                        className="rounded-md bg-red-400/80 px-2 py-0.5 font-medium text-white hover:bg-red-400 disabled:opacity-60"
                      >
                        {deletingId === s.id ? "…" : "Löschen"}
                      </button>
                      <button onClick={() => setConfirmDeleteId(null)} className="rounded-md px-2 py-0.5 text-white/70 hover:bg-white/10">
                        Nein
                      </button>
                    </span>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmDeleteId(s.id)}
                    className="absolute right-2 top-2.5 rounded-md p-1.5 text-white/30 opacity-0 transition hover:bg-red-500/20 hover:text-red-200 focus:opacity-100 group-hover:opacity-100"
                    title="Strategie löschen"
                    aria-label={`${s.name} löschen`}
                  >
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                      <path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z" clipRule="evenodd" />
                    </svg>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
