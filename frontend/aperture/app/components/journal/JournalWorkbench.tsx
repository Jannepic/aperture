"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import JournalCalendar from "./JournalCalendar";

// ── Types ─────────────────────────────────────────────────

interface JournalEntry {
  id: string;
  traded_at: string;
  symbol: string;
  direction: "long" | "short";
  lots: number;
  entry_price: number;
  stop_price: number | null;
  target_price: number | null;
  exit_price: number | null;
  result_r: number | null;
  pnl: number | null;
  screenshot: string | null;
  has_screenshot?: boolean;
  notes: string | null;
  tags: string[];
  created_at: string;
}

type FormField = {
  key: keyof typeof INITIAL_FORM;
  label: string;
  type: "text" | "number" | "datetime-local" | "select";
  required?: boolean;
  options?: { value: string; label: string }[];
  step?: string;
};

const SYMBOLS = ["GBPJPY", "XAUUSD", "GBPUSD", "USDJPY", "NSXUSD"];

const INITIAL_FORM = {
  traded_at: "",
  symbol: "GBPJPY",
  direction: "long" as "long" | "short",
  lots: "",
  entry_price: "",
  stop_price: "",
  target_price: "",
  exit_price: "",
  result_r: "",
  pnl: "",
  notes: "",
};

const FIELDS: FormField[] = [
  { key: "traded_at", label: "Datum/Zeit", type: "datetime-local", required: true },
  {
    key: "symbol",
    label: "Symbol",
    type: "select",
    required: true,
    options: SYMBOLS.map((s) => ({ value: s, label: s })),
  },
  {
    key: "direction",
    label: "Richtung",
    type: "select",
    required: true,
    options: [
      { value: "long", label: "Long" },
      { value: "short", label: "Short" },
    ],
  },
  { key: "lots", label: "Lots", type: "number", required: true, step: "0.01" },
  { key: "entry_price", label: "Entry", type: "number", required: true, step: "0.001" },
  { key: "stop_price", label: "Stop", type: "number", step: "0.001" },
  { key: "target_price", label: "Target", type: "number", step: "0.001" },
  { key: "exit_price", label: "Exit", type: "number", step: "0.001" },
  { key: "result_r", label: "Ergebnis (R)", type: "number", step: "0.01" },
  { key: "pnl", label: "P/L", type: "number", step: "0.01" },
];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ── Component ─────────────────────────────────────────────

export default function JournalWorkbench() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [form, setForm] = useState(INITIAL_FORM);
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [marketFilter, setMarketFilter] = useState("Alle");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; skipped: number } | null>(null);

  // ── Load entries ──
  const loadEntries = useCallback(async () => {
    try {
      const res = await apiFetch("/journal");
      if (res.ok) setEntries(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  // ── Import deals from cTrader ──
  async function handleImportDeals() {
    setImporting(true);
    setImportResult(null);
    try {
      const res = await apiFetch("/journal/import-deals", { method: "POST" });
      if (res.ok) {
        const result = await res.json();
        setImportResult(result);
        if (result.imported > 0) loadEntries();
      } else {
        setImportResult({ imported: -1, skipped: 0 });
      }
    } catch {
      setImportResult({ imported: -1, skipped: 0 });
    } finally {
      setImporting(false);
    }
  }

  // ── Parse screenshot via LLM ──
  async function parseScreenshot(dataUrl: string) {
    setParsing(true);
    try {
      const res = await apiFetch("/journal/parse-screenshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl }),
      });
      if (res.ok) {
        const parsed = await res.json();
        const dt = parsed.traded_at ? new Date(parsed.traded_at) : null;
        const localDt = dt
          ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}T${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`
          : "";
        setForm((prev) => ({
          ...prev,
          traded_at: localDt || prev.traded_at,
          symbol: parsed.symbol || prev.symbol,
          direction: parsed.direction || prev.direction,
          lots: parsed.lots != null ? String(parsed.lots) : prev.lots,
          entry_price: parsed.entry_price != null ? String(parsed.entry_price) : prev.entry_price,
          stop_price: parsed.stop_price != null ? String(parsed.stop_price) : prev.stop_price,
          target_price: parsed.target_price != null ? String(parsed.target_price) : prev.target_price,
          exit_price: parsed.exit_price != null ? String(parsed.exit_price) : prev.exit_price,
          pnl: parsed.pnl != null ? String(parsed.pnl) : prev.pnl,
        }));
      }
    } catch (err) {
      console.error("Screenshot parse failed:", err);
    } finally {
      setParsing(false);
    }
  }

  // ── Paste handler (Cmd+V anywhere) ──
  useEffect(() => {
    const handler = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const file = item.getAsFile();
          if (file) {
            const dataUrl = await fileToDataUrl(file);
            setScreenshotDataUrl(dataUrl);
            setShowForm(true);
            parseScreenshot(dataUrl);
          }
          break;
        }
      }
    };
    document.addEventListener("paste", handler);
    return () => document.removeEventListener("paste", handler);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Save entry ──
  async function handleSave() {
    if (!form.traded_at || !form.lots || !form.entry_price) return;
    setSaving(true);
    try {
      const body = {
        traded_at: new Date(form.traded_at).toISOString(),
        symbol: form.symbol,
        direction: form.direction,
        lots: parseFloat(form.lots),
        entry_price: parseFloat(form.entry_price),
        stop_price: form.stop_price ? parseFloat(form.stop_price) : null,
        target_price: form.target_price ? parseFloat(form.target_price) : null,
        exit_price: form.exit_price ? parseFloat(form.exit_price) : null,
        result_r: form.result_r ? parseFloat(form.result_r) : null,
        pnl: form.pnl ? parseFloat(form.pnl) : null,
        screenshot: screenshotDataUrl,
        notes: form.notes || null,
        tags: [],
      };

      const res = await apiFetch("/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        setForm(INITIAL_FORM);
        setScreenshotDataUrl(null);
        setShowForm(false);
        loadEntries();
      }
    } finally {
      setSaving(false);
    }
  }

  // ── Delete entry ──
  async function handleDelete(id: string) {
    const res = await apiFetch(`/journal/${id}`, { method: "DELETE" });
    if (res.ok) {
      setEntries((prev) => prev.filter((e) => e.id !== id));
      if (expandedId === id) setExpandedId(null);
    }
  }

  // ── Filtered entries ──
  const filtered = marketFilter === "Alle" ? entries : entries.filter((e) => e.symbol === marketFilter);

  // ── Stats (based on filtered) ──
  const totalTrades = filtered.length;
  const wins = filtered.filter((e) => e.result_r !== null && e.result_r > 0).length;
  const losses = filtered.filter((e) => e.result_r !== null && e.result_r < 0).length;
  const rated = wins + losses;
  const winrate = rated > 0 ? ((wins / rated) * 100).toFixed(0) : "–";
  const ratedEntries = filtered.filter((e) => e.result_r !== null);
  const avgR =
    ratedEntries.length > 0
      ? (ratedEntries.reduce((s, e) => s + e.result_r!, 0) / ratedEntries.length).toFixed(2)
      : "–";
  const totalPnl = filtered
    .filter((e) => e.pnl !== null)
    .reduce((s, e) => s + e.pnl!, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Trading Journal</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={handleImportDeals}
            disabled={importing}
            className="rounded-lg bg-emerald-600/80 px-4 py-2 text-sm font-medium hover:bg-emerald-500 transition disabled:opacity-40"
          >
            {importing ? "Importiert…" : "cTrader Import"}
          </button>
          <button
            onClick={() => setShowForm(!showForm)}
            className="rounded-lg bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20 transition"
          >
            {showForm ? "Abbrechen" : "+ Neuer Trade"}
          </button>
        </div>
      </div>

      {/* Import result */}
      {importResult && (
        <div className={`rounded-lg px-4 py-3 text-sm ${
          importResult.imported < 0
            ? "bg-red-500/10 text-red-400"
            : importResult.imported > 0
              ? "bg-emerald-500/10 text-emerald-400"
              : "bg-white/5 text-white/60"
        }`}>
          {importResult.imported < 0
            ? "Import fehlgeschlagen – Backend erreichbar?"
            : importResult.imported > 0
              ? `${importResult.imported} Trade(s) importiert${importResult.skipped > 0 ? `, ${importResult.skipped} übersprungen (bereits vorhanden)` : ""}`
              : importResult.skipped > 0
                ? `Alle ${importResult.skipped} Deals bereits im Journal`
                : "Keine Deals in den letzten 30 Tagen"}
          <button
            onClick={() => setImportResult(null)}
            className="ml-3 text-xs text-white/40 hover:text-white/60"
          >
            ✕
          </button>
        </div>
      )}

      {/* Market Filter */}
      <div className="flex gap-2">
        {["Alle", "GBPJPY", "XAUUSD"].map((f) => (
          <button
            key={f}
            onClick={() => setMarketFilter(f)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              marketFilter === f
                ? "bg-purple-600 text-white"
                : "bg-white/10 text-white/60 hover:bg-white/20"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {[
          { label: "Trades", value: totalTrades },
          { label: "Wins", value: wins },
          { label: "Losses", value: losses },
          { label: "Winrate", value: `${winrate}%` },
          { label: "Ø R", value: avgR },
          { label: "P/L", value: `${totalPnl >= 0 ? "+" : ""}${totalPnl.toFixed(0)}€` },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl bg-white/5 p-4 text-center ring-1 ring-white/10">
            <div className="text-xs text-white/50">{stat.label}</div>
            <div className="mt-1 text-lg font-semibold">{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Calendar */}
      <JournalCalendar entries={entries} filter={marketFilter} />

      {/* Paste hint */}
      {!showForm && (
        <div className="rounded-xl border-2 border-dashed border-white/20 p-8 text-center text-white/40">
          <p className="text-lg">Screenshot einfügen mit <kbd className="rounded bg-white/10 px-2 py-0.5 text-white/60">⌘V</kbd></p>
          <p className="mt-1 text-sm">oder &quot;+ Neuer Trade&quot; klicken</p>
        </div>
      )}

      {/* Form */}
      {showForm && (
        <div className="rounded-xl bg-white/5 p-6 ring-1 ring-white/10 space-y-4">
          {/* Screenshot preview */}
          {screenshotDataUrl ? (
            <div className="relative">
              <img
                src={screenshotDataUrl}
                alt="Screenshot"
                className="max-h-48 rounded-lg border border-white/10 object-contain"
              />
              <button
                onClick={() => setScreenshotDataUrl(null)}
                className="absolute top-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-xs hover:bg-black/80"
              >
                ✕
              </button>
            </div>
          ) : (
            <div className="rounded-lg border-2 border-dashed border-white/20 p-4 text-center text-sm text-white/40">
              Screenshot mit <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-white/60">⌘V</kbd> einfügen
            </div>
          )}

          {/* Parsing indicator */}
          {parsing && (
            <div className="flex items-center gap-2 text-sm text-fuchsia-300 animate-pulse">
              <span>Screenshot wird analysiert…</span>
            </div>
          )}

          {/* Form fields */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {FIELDS.map((f) => (
              <div key={f.key}>
                <label className="mb-1 block text-xs text-white/50">{f.label}</label>
                {f.type === "select" ? (
                  <select
                    value={form[f.key]}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm ring-1 ring-white/10"
                  >
                    {f.options!.map((o) => (
                      <option key={o.value} value={o.value} className="bg-[#3d0069]">
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type}
                    value={form[f.key]}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    step={f.step}
                    required={f.required}
                    className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm ring-1 ring-white/10 placeholder:text-white/30"
                  />
                )}
              </div>
            ))}
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1 block text-xs text-white/50">Notizen</label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={2}
              className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm ring-1 ring-white/10 placeholder:text-white/30"
              placeholder="Was lief gut? Was hättest du anders gemacht?"
            />
          </div>

          <button
            onClick={handleSave}
            disabled={saving || !form.traded_at || !form.lots || !form.entry_price}
            className="rounded-lg bg-purple-600 px-6 py-2 text-sm font-medium hover:bg-purple-500 transition disabled:opacity-40"
          >
            {saving ? "Speichert…" : "Trade speichern"}
          </button>
        </div>
      )}

      {/* Entry list */}
      {loading ? (
        <p className="text-center text-white/40">Lädt…</p>
      ) : filtered.length === 0 ? (
        <p className="text-center text-white/40">
          {entries.length === 0 ? "Noch keine Trades dokumentiert." : `Keine Trades für ${marketFilter}.`}
        </p>
      ) : (
        <div className="space-y-2">
          {filtered.map((entry) => (
            <JournalCard
              key={entry.id}
              entry={entry}
              expanded={expandedId === entry.id}
              onToggle={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
              onDelete={() => handleDelete(entry.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Trade Card ────────────────────────────────────────────

function JournalCard({
  entry,
  expanded,
  onToggle,
  onDelete,
}: {
  entry: JournalEntry;
  expanded: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [fullEntry, setFullEntry] = useState<JournalEntry | null>(null);

  useEffect(() => {
    if (expanded && entry.has_screenshot && !fullEntry) {
      apiFetch(`/journal/${entry.id}`).then(async (res) => {
        if (res.ok) setFullEntry(await res.json());
      });
    }
  }, [expanded, entry.has_screenshot, entry.id, fullEntry]);

  const screenshotSrc = fullEntry?.screenshot ?? entry.screenshot;

  const isWin = entry.result_r !== null && entry.result_r > 0;
  const isLoss = entry.result_r !== null && entry.result_r < 0;
  const date = new Date(entry.traded_at);
  const dateStr = date.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const timeStr = date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      className={`rounded-xl bg-white/5 ring-1 ring-white/10 transition ${
        expanded ? "" : "cursor-pointer hover:bg-white/[0.07]"
      }`}
    >
      {/* Summary row */}
      <div onClick={onToggle} className="flex items-center gap-4 px-4 py-3 cursor-pointer">
        <div
          className={`rounded px-2 py-0.5 text-xs font-bold ${
            entry.direction === "long" ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400"
          }`}
        >
          {entry.direction === "long" ? "LONG" : "SHORT"}
        </div>
        <span className="font-medium">{entry.symbol}</span>
        <span className="text-sm text-white/50">
          {dateStr} {timeStr}
        </span>
        <span className="text-sm text-white/50">{entry.lots} Lots</span>
        {entry.has_screenshot && <span className="text-xs text-white/30">📷</span>}
        <div className="ml-auto flex items-center gap-3">
          {entry.result_r !== null && (
            <span
              className={`text-sm font-semibold ${
                isWin ? "text-emerald-400" : isLoss ? "text-red-400" : "text-white/50"
              }`}
            >
              {entry.result_r > 0 ? "+" : ""}
              {entry.result_r.toFixed(2)} R
            </span>
          )}
          {entry.pnl !== null && (
            <span
              className={`text-sm ${
                entry.pnl > 0 ? "text-emerald-400" : entry.pnl < 0 ? "text-red-400" : "text-white/50"
              }`}
            >
              {entry.pnl > 0 ? "+" : ""}
              {entry.pnl.toFixed(2)}€
            </span>
          )}
        </div>
      </div>

      {/* Expanded details */}
      {expanded && (
        <div className="border-t border-white/10 px-4 py-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div>
              <span className="text-white/50">Entry:</span> {entry.entry_price}
            </div>
            {entry.stop_price && (
              <div>
                <span className="text-white/50">Stop:</span> {entry.stop_price}
              </div>
            )}
            {entry.target_price && (
              <div>
                <span className="text-white/50">Target:</span> {entry.target_price}
              </div>
            )}
            {entry.exit_price && (
              <div>
                <span className="text-white/50">Exit:</span> {entry.exit_price}
              </div>
            )}
          </div>

          {entry.notes && (
            <p className="text-sm text-white/70 whitespace-pre-wrap">{entry.notes}</p>
          )}

          {screenshotSrc && (
            <img
              src={screenshotSrc}
              alt="Trade Screenshot"
              className="max-h-96 rounded-lg border border-white/10 object-contain"
            />
          )}

          <button
            onClick={onDelete}
            className="rounded-lg bg-red-500/10 px-3 py-1 text-xs text-red-400 hover:bg-red-500/20 transition"
          >
            Löschen
          </button>
        </div>
      )}
    </div>
  );
}
