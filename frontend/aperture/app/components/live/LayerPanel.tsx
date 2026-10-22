"use client";

import { DEFAULT_LAYERS, type LayerKey, type Layers, OPEN_COLORS } from "@/app/components/live/LiveChart";

const STORAGE_KEY = "aperture.chartLayers";

type Item = { key: LayerKey; label: string; hint: string; swatch: React.ReactNode };

const line = (color: string, dashed = false) => (
  <span
    className="inline-block h-0 w-4 border-t-2"
    style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }}
  />
);
const box = (className: string) => <span className={`inline-block h-2.5 w-4 rounded-sm ${className}`} />;

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Strategie",
    items: [
      { key: "range", label: "Referenz-Spanne", hint: "Asien-Spanne mit Hoch und Tief", swatch: box("bg-fuchsia-400/40 ring-1 ring-fuchsia-300/60") },
      { key: "triggers", label: "Long-/Short-Trigger", hint: "Spannen-Hoch/-Tief ± Puffer – hier würde eingestiegen", swatch: line("#6ee7b7", true) },
      { key: "entryWindow", label: "Einstiegsfenster", hint: "Zeitraum, in dem ein Einstieg erlaubt ist", swatch: box("bg-white/20") },
      { key: "flat", label: "flat-Zeit", hint: "Spätestens hier wird alles geschlossen", swatch: line("#fbbf24", true) },
      { key: "trade", label: "Trade (heute)", hint: "Einstieg ●, Ausstieg ■, Stop und Ziel der aktuellen Session", swatch: <span className="text-[10px] leading-none text-white">●■</span> },
      {
        key: "zones",
        label: "Trade-Zonen",
        hint: "Jeder Trade als Kasten: grün = gewonnen, rot = verloren, grau = ±0 (laufend: Ziel- und Stop-Zone)",
        swatch: (
          <span className="flex">
            <span className="inline-block h-2.5 w-2 rounded-l-sm bg-emerald-400/60" />
            <span className="inline-block h-2.5 w-2 rounded-r-sm bg-red-400/60" />
          </span>
        ),
      },
      {
        key: "preview",
        label: "Was-wäre-wenn",
        hint: "Solange auf den Ausbruch gewartet wird: Stop und Ziel für Long und Short, falls am Trigger eingestiegen würde",
        swatch: (
          <span className="flex">
            <span className="inline-block h-2.5 w-2 rounded-l-sm border border-dashed border-emerald-300/70 bg-emerald-400/15" />
            <span className="inline-block h-2.5 w-2 rounded-r-sm border border-dashed border-red-300/70 bg-red-400/15" />
          </span>
        ),
      },
      { key: "skipped", label: "Nicht gehandelt", hint: "Tage, an denen ein Filter gegriffen hat – mit Grund", swatch: <span className="text-xs text-zinc-300">⊘</span> },
    ],
  },
  {
    title: "Markt",
    items: [
      { key: "prevDay", label: "Vortag Hoch/Tief", hint: "Hoch und Tief des vorherigen Handelstages", swatch: line("#67e8f9", true) },
      {
        key: "opens",
        label: "Börseneröffnungen",
        hint: "Tokio 09:00, London 08:00, New York 09:30 (jeweils Ortszeit)",
        swatch: (
          <span className="flex gap-0.5">
            {Object.values(OPEN_COLORS).map((c) => (
              <span key={c} className="inline-block h-3 w-0.5 rounded" style={{ background: c }} />
            ))}
          </span>
        ),
      },
      { key: "price", label: "Aktueller Kurs", hint: "Schlusskurs der letzten Kerze", swatch: line("#ffffff") },
    ],
  },
  {
    title: "Ansicht",
    items: [{ key: "crosshair", label: "Fadenkreuz", hint: "Tooltip mit Zeit und OHLC beim Drüberfahren", swatch: <span className="text-xs text-white/70">✛</span> }],
  },
];

// Gespeicherte Auswahl laden – im privaten Modus oder bei gesperrtem Speicher einfach die Standardwerte
export function loadLayers(): Layers {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULT_LAYERS, ...JSON.parse(raw) } : DEFAULT_LAYERS;
  } catch {
    return DEFAULT_LAYERS;
  }
}

function saveLayers(layers: Layers) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layers));
  } catch {
    // Speichern ist nur Komfort – ohne geht es auch
  }
}

// Seitenleiste mit Checkboxen: welche Ebenen im Chart gezeichnet werden
export default function LayerPanel({ layers, onChange }: { layers: Layers; onChange: (l: Layers) => void }) {
  const update = (next: Layers) => {
    onChange(next);
    saveLayers(next);
  };
  const allOn = Object.values(layers).every(Boolean);

  return (
    <aside className="rounded-xl bg-black/15 p-4 ring-1 ring-white/10">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wider text-white/60">Ebenen</p>
        <div className="flex gap-2 text-[11px]">
          <button
            onClick={() => update(Object.fromEntries(Object.keys(layers).map((k) => [k, !allOn])) as Layers)}
            className="text-white/50 hover:text-white"
          >
            {allOn ? "keine" : "alle"}
          </button>
          <button onClick={() => update(DEFAULT_LAYERS)} className="text-white/50 hover:text-white" title="Standard wiederherstellen">
            ↺
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-fuchsia-200/70">{group.title}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.key}>
                  <label
                    className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-sm text-white/80 transition hover:bg-white/5"
                    title={item.hint}
                  >
                    <input
                      type="checkbox"
                      checked={layers[item.key]}
                      onChange={(e) => update({ ...layers, [item.key]: e.target.checked })}
                      className="h-3.5 w-3.5 accent-fuchsia-400"
                    />
                    <span className="flex w-5 justify-center">{item.swatch}</span>
                    <span className={layers[item.key] ? "" : "text-white/40"}>{item.label}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}
