"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { humanizeFeatures, isSweep, type StrategyModule } from "@/app/components/strategies/types";

export type LiveCandle = { time: string; open: number; high: number; low: number; close: number };
export type LiveSession = {
  session: string;
  symbol: string;
  date?: string;
  timezone?: string;
  status: string;
  status_text: string;
  times?: { range_start: string; range_end: string; entry_start: string; entry_end: string; flat_at: string };
  levels?: {
    range_high?: number; range_low?: number; range_mid?: number;
    long_trigger?: number; short_trigger?: number; width_pips?: number;
    entry?: number; stop?: number; target?: number;
  };
  trade?: {
    direction: "long" | "short"; entry_time: string; entry_price: number; stop: number; target: number;
    exit_time: string | null; exit_price: number | null; exit_reason: string | null; r: number;
  } | null;
  prev_day?: { date: string; high: number; low: number } | null;
};

export type MarketOpen = { time: string; label: string };

export type DaySignal = {
  date: string;
  session: string;
  symbol: string;
  status: "traded" | "open" | "filtered" | "no_breakout" | "stop_too_wide" | "waiting";
  reason: string;
  range_high: number | null;
  range_low: number | null;
  direction: "long" | "short" | null;
  entry_time: string | null;
  entry_price: number | null;
  stop: number | null;
  target: number | null;
  exit_time: string | null;
  exit_price: number | null;
  exit_reason: string | null;
  r: number | null;
  outcome: "win" | "loss" | "flat" | null;
};

const OUTCOME_COLOR = { win: "#34d399", loss: "#f87171", flat: "#a1a1aa" } as const;

export type ZoneOrderBlock = {
  time: string; high: number; low: number; direction: "bullish" | "bearish";
  strength: number; mitigated: boolean;
};
export type ZoneFVG = {
  time: string; high: number; low: number; direction: "bullish" | "bearish"; filled: boolean;
};
export type ZoneKeyLevel = { label: string; price: number; kind: string };
export type ChartZones = {
  order_blocks: ZoneOrderBlock[];
  fvgs: ZoneFVG[];
  key_levels: ZoneKeyLevel[];
};

export type LayerKey =
  | "range" | "triggers" | "entryWindow" | "flat" | "trade" | "price" | "crosshair" | "prevDay" | "opens"
  | "zones" | "skipped" | "preview" | "orderBlocks" | "fvgs" | "keyLevels";
export type Layers = Record<LayerKey, boolean>;
export const DEFAULT_LAYERS: Layers = {
  range: true, triggers: true, entryWindow: true, flat: true, trade: true,
  price: true, crosshair: true, prevDay: false, opens: false,
  zones: true, skipped: true, preview: true,
  orderBlocks: true, fvgs: true, keyLevels: true,
};
export const OPEN_COLORS: Record<string, string> = { Tokio: "#f472b6", London: "#60a5fa", "New York": "#fb923c" };

export type ChartRange = "session" | "1d" | "3d" | "all";
export type ChartTimeframe = 1 | 3 | 5 | 15 | 60;

const ms = (iso: string) => new Date(iso).getTime();
const W_TOTAL = 960;
const PAD_LEFT = 64;
const PLOT_W = W_TOTAL - PAD_LEFT - 104;
const MAX_SESSION = 240; // so viele Kerzen höchstens beim Öffnen der Sitzungs-Ansicht (1m: ~4 h)
const MAX_OVERVIEW = 320; // … bei 1 Tag / 3 Tage / Alle
const MIN_VISIBLE = 20; // weiter reinzoomen ergibt keinen Sinn
const HOUR = 3_600_000;
const clampZoom = (z: number) => Math.min(20, Math.max(0.2, z));

// Yahoo liefert für Forex im 1m-Takt nur EINEN Kurs pro Minute (Open = High = Low = Close).
export const isSnapshotData = (candles: LiveCandle[]) =>
  candles.length > 10 && candles.filter((c) => c.high === c.low).length / candles.length > 0.9;

// Dann bauen wir echte Kerzen aus zwei Kursen: Open = Schluss der Minute davor, Close = aktueller Kurs.
function fromSnapshots(candles: LiveCandle[]): LiveCandle[] {
  return candles.map((c, i) => {
    const open = i > 0 ? candles[i - 1].close : c.open;
    return { ...c, open, high: Math.max(c.high, open), low: Math.min(c.low, open) };
  });
}

type ChartCandle = LiveCandle & { t: number; day: string; mod: number; hhmm: string };

function aggregate(candles: LiveCandle[], minutes: ChartTimeframe, timezone: string): ChartCandle[] {
  const size = minutes * 60_000;
  const out: ChartCandle[] = [];
  // EIN Formatter für alle Kerzen – toLocaleString(…, { timeZone }) baut bei jedem Aufruf einen neuen (langsam)
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  for (const c of candles) {
    const t = Math.floor(ms(c.time) / size) * size;
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    } else {
      const parts = Object.fromEntries(fmt.formatToParts(t).map((p) => [p.type, p.value]));
      const hhmm = `${parts.hour}:${parts.minute}`;
      out.push({
        ...c, t, time: new Date(t).toISOString(),
        day: `${parts.year}-${parts.month}-${parts.day}`, mod: Number(parts.hour) * 60 + Number(parts.minute), hhmm,
      });
    }
  }
  return out;
}

export default function LiveChart({
  candles: raw,
  sessions,
  symbol,
  timezone,
  range,
  timeframe,
  layers = DEFAULT_LAYERS,
  opens = [],
  signals = [],
  modules = {},
  instrument,
  chartZones,
}: {
  candles: LiveCandle[];
  sessions: LiveSession[];
  symbol: string;
  timezone: string;
  range: ChartRange;
  timeframe: ChartTimeframe;
  layers?: Layers;
  opens?: MarketOpen[];
  signals?: DaySignal[];
  modules?: Record<string, StrategyModule>; // Regeln je Sitzung (für die Was-wäre-wenn-Vorschau)
  instrument?: { pip: number; digits: number; unit?: string }; // vom Backend: Größe einer Einheit + Nachkommastellen
  chartZones?: ChartZones;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  // Sichtbarer Ausschnitt: count = Anzahl sichtbarer Kerzen, end = Index der letzten (null = immer die neueste)
  const [view, setView] = useState<{ count: number; end: number | null } | null>(null);
  // Ziehen: "pan" = Chart verschieben, "y" = an der Preisachse ziehen (Höhe strecken/stauchen)
  const [drag, setDrag] = useState<{ mode: "pan" | "y"; x: number; y: number; end: number; zoom: number; pan: number } | null>(null);
  // Preisachse: zoom > 1 = gestreckt, pan = Verschiebung in Anteilen der automatischen Höhe; {1, 0} = automatisch
  const [yView, setYView] = useState({ zoom: 1, pan: 0 });
  const yManual = yView.zoom !== 1 || yView.pan !== 0;
  const clipId = `plot-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`; // useId enthält Sonderzeichen, die in url(#…) stören

  // 1. ALLE geladenen Kerzen in der gewählten Kerzengröße – der Zeitraum bestimmt nur den Start-Ausschnitt,
  //    man kann also jederzeit nach links in ältere Tage ziehen
  const snapshot = useMemo(() => isSnapshotData(raw), [raw]);
  const all = useMemo(() => aggregate(snapshot ? fromSnapshots(raw) : raw, timeframe, timezone), [raw, snapshot, timeframe, timezone]);

  // 2. Start-Ausschnitt je Zeitraum; zu viele Kerzen → gekürzt, damit sie lesbar bleiben (rauszoomen geht trotzdem)
  const N = all.length;
  const focusTimes = sessions.find((s) => s.times)?.times;
  const defaultView = (() => {
    if (!N) return { count: 0, end: null };
    const lastT = all[N - 1].t;
    let from = -Infinity;
    let to = Infinity;
    let keepStart = false;
    if (range === "session") {
      if (focusTimes) {
        // 30 Min vor dem Einstiegsfenster bis kurz nach flat → Einstieg und Trade sofort im Bild
        from = ms(focusTimes.entry_start) - 30 * 60_000;
        to = ms(focusTimes.flat_at) + 15 * 60_000;
        keepStart = true;
      } else from = lastT - 6 * HOUR;
    } else if (range === "1d") from = lastT - 24 * HOUR;
    else if (range === "3d") from = lastT - 72 * HOUR;
    const max = range === "session" ? MAX_SESSION : MAX_OVERVIEW;
    let s0 = all.findIndex((c) => c.t >= from);
    if (s0 === -1) s0 = N - Math.min(N, max);
    let e0 = N - 1;
    while (e0 > s0 && all[e0].t > to) e0--;
    if (e0 - s0 + 1 > max) {
      if (keepStart) e0 = s0 + max - 1;
      else s0 = e0 - max + 1;
    }
    const count = Math.max(Math.min(N, MIN_VISIBLE), e0 - s0 + 1);
    return { count, end: e0 >= N - 1 ? null : Math.max(e0, count - 1) };
  })();
  const v = view ?? defaultView;
  const count = Math.max(Math.min(N, MIN_VISIBLE), Math.min(N, v.count));
  const endIdx = v.end == null ? N - 1 : Math.min(N - 1, Math.max(count - 1, v.end));
  const startIdx = Math.max(0, endIdx - count + 1);

  // Aktuellen Ausschnitt für den Mausrad-Handler merken (der wird nur einmal registriert)
  const viewRef = useRef({ N, count, startIdx });
  useEffect(() => {
    viewRef.current = { N, count, startIdx };
  });

  // Mausrad = zoomen (um die Mausposition herum). Natives Event, damit die Seite nicht mitscrollt.
  // Events werden gesammelt und höchstens einmal pro Bild angewendet → kein Ruckeln bei Trackpads.
  const hasData = N >= 2;
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !hasData) return;
    let delta = 0;
    let yDelta = 0;
    let anchorF = 0.5;
    let frame = 0;
    const apply = () => {
      frame = 0;
      if (yDelta) {
        const d = yDelta;
        yDelta = 0;
        setYView((yv) => ({ ...yv, zoom: clampZoom(yv.zoom * Math.exp(-d * 0.0015)) }));
      }
      if (!delta) return;
      const { N, count, startIdx } = viewRef.current;
      const next = Math.round(Math.min(N, Math.max(MIN_VISIBLE, count * Math.exp(delta * 0.0015))));
      delta = 0;
      if (next === count) return;
      const anchor = startIdx + anchorF * count;
      const newEnd = Math.min(N - 1, Math.max(next - 1, Math.round(anchor - anchorF * next) + next - 1));
      setView({ count: next, end: newEnd >= N - 1 ? null : newEnd });
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const px = ((e.clientX - box.left) / box.width) * W_TOTAL;
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; // Firefox meldet Zeilen statt Pixel
      if (px < PAD_LEFT || px > PAD_LEFT + PLOT_W) yDelta += d; // über einer Preisachse → Höhe
      else {
        anchorF = Math.min(1, Math.max(0, (px - PAD_LEFT) / PLOT_W));
        delta += d;
      }
      if (!frame) frame = requestAnimationFrame(apply);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(frame);
    };
  }, [hasData]);

  const candles = all.slice(startIdx, endIdx + 1);

  if (candles.length < 2) {
    return <p className="py-16 text-center text-sm text-white/50">Keine Kerzen in diesem Ausschnitt.</p>;
  }

  const W = W_TOTAL;
  const H = 380;
  const P = { top: 16, right: 104, bottom: 54, left: PAD_LEFT };
  const n = candles.length;
  const plotW = W - P.left - P.right;
  const step = plotW / n;
  const x = (i: number) => P.left + (i + 0.5) * step;
  const first = candles[0].t;
  const last = candles[n - 1].t;
  const idx = (iso: string) => {
    const t = ms(iso);
    if (t < first || t > last + timeframe * 60_000) return null;
    const i = candles.findIndex((c) => c.t + timeframe * 60_000 > t);
    return i === -1 ? n - 1 : i;
  };
  // Liegt der Zeitraum a–b (teilweise) im Ausschnitt? Dann an den Rand geklemmte Indizes verwenden.
  const visible = (a: string, b: string) => ms(a) <= last + timeframe * 60_000 && ms(b) >= first;
  const clampIdx = (iso: string) => {
    const t = ms(iso);
    if (t < first) return 0;
    return idx(iso) ?? n - 1;
  };
  const latestIso = all[N - 1].time;
  const zoneVisible = (sig: DaySignal) =>
    (sig.status === "traded" || sig.status === "open") && sig.entry_time != null && visible(sig.entry_time, sig.exit_time ?? latestIso);

  // Was-wäre-wenn: solange die Strategie auf den Ausbruch wartet, Stop + Ziel für beide Richtungen ausrechnen
  // (gleiche Regeln wie im Backend; echter Einstieg ist der Kerzenschluss jenseits des Triggers → Werte sind „ca.“)
  const pip = instrument?.pip ?? (symbol.endsWith("JPY") ? 0.01 : 0.0001);
  const previews = !layers.preview ? [] : sessions.flatMap((s) => {
    const m = modules[s.session];
    const l = s.levels ?? {};
    // nur A1: beim Sweep stehen Einstieg und Stop erst fest, wenn der Sweep passiert ist
    if (!m || isSweep(m) || s.status !== "waiting_breakout" || !s.times || !visible(s.times.entry_start, s.times.flat_at)) return [];
    if (l.long_trigger == null || l.short_trigger == null || l.range_mid == null || l.range_high == null || l.range_low == null) return [];
    const { long_trigger, short_trigger, range_mid, range_high, range_low } = l;
    const times = s.times;
    return (["long", "short"] as const).map((dir) => {
      const entry = dir === "long" ? long_trigger : short_trigger;
      const stop = m.stop === "range_middle" ? range_mid : dir === "long" ? range_low : range_high;
      const risk = Math.abs(entry - stop);
      const stopPips = Math.round((risk / pip) * 10) / 10;
      return {
        key: `${s.session}-${dir}`, dir, times, entry, stop, stopPips, targetR: m.target_r,
        target: entry + (dir === "long" ? 1 : -1) * m.target_r * risk,
        tooWide: stopPips > m.max_stop_pips, maxStop: m.max_stop_pips,
      };
    });
  });

  const levels = [
    ...sessions.flatMap((s) => {
      const out: (number | undefined)[] = [];
      if (!s.times || !visible(s.times.range_start, s.times.flat_at)) return out;
      if (layers.prevDay && s.prev_day) out.push(s.prev_day.high, s.prev_day.low);
      const l = s.levels ?? {};
      if (layers.range) out.push(l.range_high, l.range_low);
      if (layers.trade && s.trade) out.push(s.trade.stop, s.trade.target);
      if (layers.triggers && !s.trade) out.push(l.long_trigger, l.short_trigger);
      return out;
    }),
    ...(layers.zones ? signals.filter(zoneVisible).flatMap((sig) => [sig.stop, sig.target]) : []),
    ...previews.filter((pv) => !pv.tooWide).flatMap((pv) => [pv.stop, pv.target]),
    ...(layers.keyLevels && chartZones ? chartZones.key_levels.map((kl) => kl.price) : []),
    ...(layers.orderBlocks && chartZones ? chartZones.order_blocks.flatMap((ob) => [ob.high, ob.low]) : []),
  ].filter((v): v is number => v != null);
  let min = Math.min(...levels);
  let max = Math.max(...levels);
  for (const c of candles) {
    if (c.low < min) min = c.low;
    if (c.high > max) max = c.high;
  }
  const pad = Math.max((max - min) * 0.06, 2 * (instrument?.pip ?? (symbol.endsWith("JPY") ? 0.01 : 0.0001)));
  const autoSpan = max - min + 2 * pad;
  const span = autoSpan / yView.zoom;
  const center = (min + max) / 2 + yView.pan * autoSpan;
  const lo = center - span / 2;
  const hi = center + span / 2;
  const plotH = H - P.top - P.bottom;
  const y = (p: number) => P.top + (1 - (p - lo) / (hi - lo)) * (H - P.top - P.bottom);
  const cw = Math.min(14, Math.max(1, step * 0.68));
  const digits = instrument?.digits ?? (symbol.endsWith("JPY") ? 3 : 5);
  const priceTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 5);

  const spanMin = (last - first) / 60_000;
  const minuteStep = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440].find((m) => spanMin / m <= 9) ?? 1440;
  const fmtTime = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: timezone });
  const fmtDay = (t: number) => new Date(t).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: timezone });
  const dayOf = (t: number) => new Date(t).toLocaleDateString("de-DE", { timeZone: timezone });
  const hhmm = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: timezone });
  const entryStart = sessions.find((s) => s.times)?.times?.entry_start;
  const entryStartHHMM = entryStart ? hhmm(ms(entryStart)) : "09:00";
  const entryStartIdx = (isoDate: string) => {
    const i = candles.findIndex((c) => c.day === isoDate && c.hhmm >= entryStartHHMM);
    return i === -1 ? null : i;
  };
  const ticks: { i: number; time: string; day?: string }[] = [];
  candles.forEach((c, i) => {
    const prev = candles[i - 1];
    const newDay = !prev || c.day !== prev.day;
    const onGrid = c.mod % minuteStep === 0;
    if (onGrid || (newDay && i > 0)) {
      if (ticks.length && i - ticks[ticks.length - 1].i < 4) return; // Überlappung vermeiden
      ticks.push({ i, time: c.hhmm, day: newDay || i === 0 || c.mod === 0 ? fmtDay(c.t) : undefined });
    }
  });

  // Zeitzone für die Achsenbeschriftung, z. B. „Uhrzeit Berlin (MESZ)“
  const city = timezone.split("/").pop()?.replace("_", " ") ?? timezone;
  const tzShort =
    new Intl.DateTimeFormat("de-DE", { timeZone: timezone, timeZoneName: "short" })
      .formatToParts(new Date(last))
      .find((p) => p.type === "timeZoneName")?.value ?? "";
  const axisTitle = `Uhrzeit ${city === "Berlin" ? "Deutschland" : city} (${tzShort})`;

  // Linie im Chart; das Preis-Schild rechts wird gesammelt und am Ende ohne Überlappung gezeichnet
  const labels: { v: number; color: string; text: string }[] = [];
  const level = (key: string, v: number | undefined, from: number, to: number, color: string, label: string, dash?: string) => {
    if (v == null) return null;
    labels.push({ v, color, text: `${label} ${v.toFixed(digits)}` });
    return <line key={key} x1={x(from)} x2={x(to)} y1={y(v)} y2={y(v)} stroke={color} strokeWidth="1.3" strokeDasharray={dash} />;
  };
  const renderLabels = () => {
    const gap = 17;
    const items = labels
      .map((l) => ({ ...l, y0: y(l.v) }))
      .filter((l) => l.y0 >= P.top - 4 && l.y0 <= H - P.bottom + 4)
      .sort((a, b) => a.y0 - b.y0);
    // von oben nach unten auseinanderschieben, falls unten zu wenig Platz: von unten wieder hoch
    const ys = items.map((l) => l.y0);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap);
    if (ys.length && ys[ys.length - 1] > H - P.bottom) {
      ys[ys.length - 1] = H - P.bottom;
      for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - gap);
    }
    return items.map((l, i) => (
      <g key={`label-${i}`}>
        {Math.abs(ys[i] - l.y0) > 1 && (
          <polyline points={`${W - P.right},${l.y0} ${W - P.right + 4},${ys[i]}`} fill="none" stroke={l.color} strokeOpacity="0.6" />
        )}
        <rect x={W - P.right + 4} y={ys[i] - 8} width={P.right - 6} height="16" rx="4" fill="#1a0030" />
        <rect x={W - P.right + 4} y={ys[i] - 8} width={P.right - 6} height="16" rx="4" fill={l.color} fillOpacity="0.2" />
        <text x={W - P.right + 9} y={ys[i] + 4} fontSize="10.5" fill={l.color}>{l.text}</text>
      </g>
    ));
  };

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return;
    if (drag) {
      const dy = ((e.clientY - drag.y) / box.height) * H; // in SVG-Einheiten
      if (drag.mode === "y") {
        // nach oben ziehen = strecken, nach unten = stauchen
        setYView({ zoom: clampZoom(drag.zoom * Math.exp(-dy * 0.012)), pan: drag.pan });
        return;
      }
      // Ziehen: um so viele Kerzen verschieben, wie die Maus Kerzenbreiten zurückgelegt hat
      const shift = Math.round(((e.clientX - drag.x) / box.width) * W / step);
      const newEnd = Math.min(N - 1, Math.max(count - 1, drag.end - shift));
      setView({ count, end: newEnd >= N - 1 ? null : newEnd });
      if (yManual) setYView({ zoom: drag.zoom, pan: drag.pan + dy / plotH / drag.zoom });
      setHover(null);
      return;
    }
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.floor((px - P.left) / step);
    const next = i >= 0 && i < n ? i : null;
    if (next !== hover) setHover(next);
  }

  const onAxis = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return false;
    const px = ((e.clientX - box.left) / box.width) * W;
    return px < P.left || px > W - P.right;
  };

  const zoomBy = (factor: number) => {
    const next = Math.round(Math.min(N, Math.max(MIN_VISIBLE, count * factor)));
    const newEnd = Math.min(N - 1, Math.max(next - 1, endIdx));
    setView({ count: next, end: v.end == null ? null : newEnd });
  };
  // um k Kerzen verschieben (negativ = in die Vergangenheit)
  const panBy = (k: number) => {
    const e = Math.min(N - 1, Math.max(count - 1, endIdx + k));
    setView({ count, end: e >= N - 1 ? null : e });
  };

  const h = hover != null ? candles[hover] : null;
  const btn = "rounded px-2 py-0.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <div className="flex flex-col gap-2">
      {/* Navigation: sichtbarer Zeitraum + Blättern/Zoomen */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-white/50">
          {fmtDay(first)} {fmtTime(first)} – {dayOf(first) === dayOf(last) ? "" : `${fmtDay(last)} `}{fmtTime(last)}
          <span className="text-white/30"> · {n} Kerzen · Mausrad = Zoom, Ziehen = verschieben, Preisachse ziehen = Höhe</span>
        </span>
        <div className="flex items-center gap-1 rounded-lg bg-black/20 p-1 ring-1 ring-white/10">
          <button onClick={() => panBy(-Math.round(count * 0.8))} disabled={startIdx === 0} className={btn} title="Ältere Kerzen">◀ älter</button>
          <button onClick={() => panBy(Math.round(count * 0.8))} disabled={endIdx === N - 1} className={btn} title="Neuere Kerzen">neuer ▶</button>
          <span className="mx-1 h-4 w-px bg-white/15" />
          <button onClick={() => zoomBy(1.4)} disabled={count >= N} className={btn} title="Herauszoomen">−</button>
          <button onClick={() => zoomBy(1 / 1.4)} disabled={count <= MIN_VISIBLE} className={btn} title="Hineinzoomen">+</button>
          {yManual && (
            <button onClick={() => setYView({ zoom: 1, pan: 0 })} className={btn} title="Höhe wieder automatisch anpassen (oder Doppelklick auf die Preisachse)">↕ auto</button>
          )}
          <button onClick={() => { setView(null); setYView({ zoom: 1, pan: 0 }); }} className={btn} title="Ausschnitt zurücksetzen">⟲</button>
        </div>
      </div>
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className={`h-auto w-full select-none ${drag?.mode === "y" ? "cursor-ns-resize" : drag ? "cursor-grabbing" : "cursor-crosshair"}`}
      role="img"
      aria-label={`Kurs-Chart ${symbol}`}
      onMouseMove={onMove}
      onMouseDown={(e) =>
        setDrag({ mode: onAxis(e) ? "y" : "pan", x: e.clientX, y: e.clientY, end: endIdx, zoom: yView.zoom, pan: yView.pan })
      }
      onMouseUp={() => setDrag(null)}
      onDoubleClick={(e) => onAxis(e) && setYView({ zoom: 1, pan: 0 })}
      onMouseLeave={() => { setDrag(null); setHover(null); }}
    >
      {/* Hintergrund + Preis-Raster */}
      <rect x={P.left} y={P.top} width={plotW} height={H - P.top - P.bottom} fill="black" fillOpacity="0.12" rx="6" />
      {priceTicks.map((p) => (
        <g key={p}>
          <line x1={P.left} x2={W - P.right} y1={y(p)} y2={y(p)} stroke="white" strokeOpacity="0.06" />
          <text x={P.left - 8} y={y(p) + 4} textAnchor="end" fontSize="10.5" fill="white" fillOpacity="0.45">{p.toFixed(digits)}</text>
        </g>
      ))}

      {/* X-Achse */}
      <line x1={P.left} x2={W - P.right} y1={H - P.bottom} y2={H - P.bottom} stroke="white" strokeOpacity="0.25" />
      <text x={W - P.right} y={H - 4} textAnchor="end" fontSize="10.5" fill="white" fillOpacity="0.55">{axisTitle} →</text>
      <text x={P.left - 8} y={P.top - 4} textAnchor="end" fontSize="10.5" fill="white" fillOpacity="0.55">Kurs</text>
      {ticks.map((t) => (
        <g key={`${t.i}-${t.time}`}>
          <line x1={x(t.i)} x2={x(t.i)} y1={P.top} y2={H - P.bottom} stroke="white" strokeOpacity={t.day ? 0.14 : 0.05} />
          <line x1={x(t.i)} x2={x(t.i)} y1={H - P.bottom} y2={H - P.bottom + 4} stroke="white" strokeOpacity="0.4" />
          <text x={x(t.i)} y={H - P.bottom + 16} textAnchor="middle" fontSize="10.5" fill="white" fillOpacity="0.6">{t.time}</text>
          {t.day && (
            <text x={x(t.i)} y={H - P.bottom + 30} textAnchor="middle" fontSize="10" fontWeight="600" fill="#f0abfc" fillOpacity="0.8">{t.day}</text>
          )}
        </g>
      ))}

      <defs>
        <clipPath id={clipId}>
          <rect x={P.left} y={P.top} width={plotW} height={plotH} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
      {/* Zonen der Sessions */}
      {sessions.map((s) => {
        if (!s.times) return null;
        const rangeIn = visible(s.times.range_start, s.times.range_end);
        const entryIn = visible(s.times.entry_start, s.times.entry_end);
        const r0 = clampIdx(s.times.range_start), r1 = clampIdx(s.times.range_end);
        const e0 = clampIdx(s.times.entry_start), e1 = clampIdx(s.times.entry_end), f = idx(s.times.flat_at);
        const l = s.levels ?? {};
        return (
          <g key={`zone-${s.session}`}>
            {layers.range && rangeIn && l.range_high != null && l.range_low != null && (
              <rect x={x(r0) - step / 2} width={x(r1) - x(r0) + step} y={y(l.range_high)} height={y(l.range_low) - y(l.range_high)}
                fill="#e879f9" fillOpacity="0.12" stroke="#e879f9" strokeOpacity="0.5" rx="2" />
            )}
            {layers.entryWindow && entryIn && (
              <rect x={x(e0) - step / 2} width={Math.max(step, x(e1) - x(e0))} y={P.top} height={H - P.top - P.bottom} fill="white" fillOpacity="0.05" />
            )}
            {layers.flat && f != null && (
              <>
                <line x1={x(f)} x2={x(f)} y1={P.top} y2={H - P.bottom} stroke="#fbbf24" strokeOpacity="0.7" strokeDasharray="4 4" />
                <text x={x(f) + 4} y={P.top + 12} fontSize="10" fill="#fbbf24" fillOpacity="0.85">flat</text>
              </>
            )}
          </g>
        );
      })}

      {/* Börseneröffnungen */}
      {layers.opens &&
        opens.map((o) => {
          const i = idx(o.time);
          if (i == null) return null;
          const color = OPEN_COLORS[o.label] ?? "#ffffff";
          return (
            <g key={o.time + o.label}>
              <line x1={x(i)} x2={x(i)} y1={P.top} y2={H - P.bottom} stroke={color} strokeOpacity="0.55" strokeDasharray="1 3" />
              <text x={x(i) + 3} y={H - P.bottom - 6} fontSize="9.5" fill={color} fillOpacity="0.9">{o.label}</text>
            </g>
          );
        })}

      {/* Vortag Hoch/Tief über die ganze Breite */}
      {layers.prevDay &&
        sessions.map((s) =>
          s.prev_day && s.times && visible(s.times.range_start, s.times.flat_at) ? (
            <g key={`prev-${s.session}`}>
              {level("pdh", s.prev_day.high, 0, n - 1, "#67e8f9", "Vortag H", "8 4")}
              {level("pdl", s.prev_day.low, 0, n - 1, "#67e8f9", "Vortag L", "8 4")}
            </g>
          ) : null,
        )}

      {/* Trade-Zonen: grün = gewonnen, rot = verloren, grau = ±0; laufend: Ziel-/Stop-Zone getrennt */}
      {layers.zones &&
        signals.map((sig) => {
          if (sig.entry_time == null || sig.entry_price == null || sig.stop == null || sig.target == null) return null;
          if (!zoneVisible(sig)) return null;
          const i0 = clampIdx(sig.entry_time);
          const i1 = clampIdx(sig.exit_time ?? latestIso);
          const x0 = x(i0) - step / 2;
          const w = Math.max(step, x(i1) - x(i0) + step);
          const top = y(Math.max(sig.stop, sig.target));
          const bottom = y(Math.min(sig.stop, sig.target));
          if (sig.status === "open" || !sig.outcome) {
            return (
              <g key={`zone-${sig.date}-${sig.session}`}>
                <rect x={x0} width={w} y={Math.min(y(sig.target), y(sig.entry_price))} height={Math.abs(y(sig.target) - y(sig.entry_price))}
                  fill="#34d399" fillOpacity="0.14" />
                <rect x={x0} width={w} y={Math.min(y(sig.stop), y(sig.entry_price))} height={Math.abs(y(sig.stop) - y(sig.entry_price))}
                  fill="#f87171" fillOpacity="0.14" />
              </g>
            );
          }
          const color = OUTCOME_COLOR[sig.outcome];
          return (
            <g key={`zone-${sig.date}-${sig.session}`}>
              <rect x={x0} width={w} y={top} height={bottom - top} fill={color} fillOpacity="0.2" stroke={color} strokeOpacity="0.7" rx="2" />
              <line x1={x0} x2={x0 + w} y1={y(sig.entry_price)} y2={y(sig.entry_price)} stroke="white" strokeOpacity="0.35" strokeDasharray="2 2" />
            </g>
          );
        })}

      {/* Order Blocks */}
      {layers.orderBlocks && chartZones?.order_blocks.map((ob, i) => {
        const obIdx = idx(ob.time);
        if (obIdx == null) return null;
        const w = Math.max(step * 2, (n - 1 - obIdx) * step);
        const color = ob.direction === "bullish" ? "#3b82f6" : "#ef4444";
        return (
          <g key={`ob-${i}`}>
            <rect x={x(obIdx) - step / 2} width={w} y={y(ob.high)} height={Math.abs(y(ob.low) - y(ob.high))}
              fill={color} fillOpacity={ob.mitigated ? 0.06 : 0.15} stroke={color} strokeOpacity={ob.mitigated ? 0.2 : 0.5}
              strokeDasharray={ob.mitigated ? "3 3" : undefined} rx="2" />
            {!ob.mitigated && (
              <text x={x(obIdx) + 4} y={y(ob.high) - 4} fontSize="9" fill={color} fillOpacity="0.8">
                OB {ob.direction === "bullish" ? "▲" : "▼"}
              </text>
            )}
          </g>
        );
      })}

      {/* Fair Value Gaps */}
      {layers.fvgs && chartZones?.fvgs.map((fvg, i) => {
        const fvgIdx = idx(fvg.time);
        if (fvgIdx == null) return null;
        const w = Math.max(step * 2, (n - 1 - fvgIdx) * step);
        const color = fvg.direction === "bullish" ? "#22d3ee" : "#f97316";
        return (
          <g key={`fvg-${i}`}>
            <rect x={x(fvgIdx) - step / 2} width={w} y={y(fvg.high)} height={Math.abs(y(fvg.low) - y(fvg.high))}
              fill={color} fillOpacity={fvg.filled ? 0.04 : 0.12} stroke={color} strokeOpacity={fvg.filled ? 0.15 : 0.4}
              strokeDasharray={fvg.filled ? "2 2" : undefined} rx="1" />
            {!fvg.filled && (
              <text x={x(fvgIdx) + 4} y={y(fvg.high) - 3} fontSize="8.5" fill={color} fillOpacity="0.75">
                FVG
              </text>
            )}
          </g>
        );
      })}

      {/* Key Levels */}
      {layers.keyLevels && chartZones?.key_levels.map((kl, i) => {
        const color = kl.kind.startsWith("daily") ? "#fbbf24" : "#a78bfa";
        const dash = kl.kind.startsWith("weekly") ? "6 4" : "4 3";
        return level(`kl-${i}`, kl.price, 0, n - 1, color, kl.label, dash);
      })}

      {/* Kerzen: alle Dochte + Körper als je ein Pfad pro Farbe (wenige DOM-Elemente → flüssiges Zoomen) */}
      {(() => {
        const wick = { up: "", down: "" };
        const body = { up: "", down: "" };
        candles.forEach((c, i) => {
          const k = c.close >= c.open ? "up" : "down";
          const cx = x(i);
          wick[k] += `M${cx.toFixed(1)} ${y(c.high).toFixed(1)}V${y(c.low).toFixed(1)}`;
          const top = y(Math.max(c.open, c.close));
          const hgt = Math.max(0.8, Math.abs(y(c.open) - y(c.close)));
          body[k] += `M${(cx - cw / 2).toFixed(1)} ${top.toFixed(1)}h${cw.toFixed(1)}v${hgt.toFixed(1)}h${(-cw).toFixed(1)}Z`;
        });
        return (
          <g>
            <path d={wick.up} stroke="#34d399" strokeWidth="1" fill="none" />
            <path d={wick.down} stroke="#f87171" strokeWidth="1" fill="none" />
            <path d={body.up} fill="#34d399" />
            <path d={body.down} fill="#f87171" />
          </g>
        );
      })()}

      {/* Linien und Trade */}
      {sessions.map((s) => {
        if (!s.times || !visible(s.times.range_start, s.times.flat_at)) return null;
        const start = clampIdx(s.times.range_start);
        const end = Math.min(n - 1, clampIdx(s.times.flat_at) + Math.round(60 / timeframe));
        const l = s.levels ?? {};
        const t = s.trade;
        const ei = t ? idx(t.entry_time) : null;
        const xi = t?.exit_time ? idx(t.exit_time) : null;
        return (
          <g key={`lines-${s.session}`}>
            {layers.range && level("h", l.range_high, start, end, "#e879f9", "Hoch")}
            {layers.range && level("l", l.range_low, start, end, "#e879f9", "Tief")}
            {layers.triggers && !t && level("lt", l.long_trigger, start, end, "#6ee7b7", "Long ▲", "2 3")}
            {layers.triggers && !t && level("st", l.short_trigger, start, end, "#fca5a5", "Short ▼", "2 3")}
            {layers.trade && t && level("sl", t.stop, ei ?? start, end, "#f87171", "Stop", "6 3")}
            {layers.trade && t && level("tp", t.target, ei ?? start, end, "#34d399", "Ziel", "6 3")}
            {layers.trade && t && ei != null && xi != null && t.exit_price != null && (
              <line x1={x(ei)} y1={y(t.entry_price)} x2={x(xi)} y2={y(t.exit_price)} stroke="white" strokeOpacity="0.7" strokeDasharray="3 3" />
            )}
            {layers.trade && t && ei != null && <circle cx={x(ei)} cy={y(t.entry_price)} r="5" fill="white" stroke="#3d0069" strokeWidth="2" />}
            {layers.trade && t && xi != null && t.exit_price != null && <rect x={x(xi) - 4} y={y(t.exit_price) - 4} width="8" height="8" fill="white" />}
          </g>
        );
      })}

      {/* Ergebnis-Labels der Trade-Zonen */}
      {layers.zones &&
        signals.map((sig) => {
          if ((sig.status !== "traded" && sig.status !== "open") || sig.entry_time == null || sig.r == null || sig.stop == null || sig.target == null) return null;
          const i0 = idx(sig.entry_time);
          if (i0 == null) return null;
          const color = sig.outcome ? OUTCOME_COLOR[sig.outcome] : "#e0f2fe";
          const label = `${sig.direction === "long" ? "▲" : "▼"} ${sig.r > 0 ? "+" : ""}${sig.r.toFixed(2)} R${sig.status === "open" ? " (läuft)" : ""}`;
          const ly = y(Math.max(sig.stop, sig.target)) - 6;
          return (
            <g key={`zl-${sig.date}-${sig.session}`}>
              <rect x={x(i0) - step / 2} y={ly - 12} width={label.length * 6.4 + 10} height="16" rx="4" fill="#1a0030" fillOpacity="0.85" />
              <text x={x(i0) - step / 2 + 5} y={ly} fontSize="10.5" fontWeight="600" fill={color}>{label}</text>
            </g>
          );
        })}

      {/* Nicht gehandelte Tage: kleiner grauer Hinweis zu Beginn des Einstiegsfensters (bzw. beim verworfenen Ausbruch) */}
      {layers.skipped &&
        signals.map((sig) => {
          if (sig.status !== "filtered" && sig.status !== "no_breakout" && sig.status !== "stop_too_wide") return null;
          const i = sig.entry_time ? idx(sig.entry_time) : entryStartIdx(sig.date);
          if (i == null) return null;
          const label = `⊘ ${sig.status === "no_breakout" ? "kein Ausbruch" : humanizeFeatures(sig.reason)}`;
          return (
            <g key={`skip-${sig.date}-${sig.session}`}>
              <line x1={x(i)} x2={x(i)} y1={P.top + 22} y2={H - P.bottom} stroke="#a1a1aa" strokeOpacity="0.35" strokeDasharray="2 4" />
              <rect x={x(i) - 2} y={P.top + 8} width={label.length * 6 + 10} height="16" rx="4" fill="#a1a1aa" fillOpacity="0.18" />
              <text x={x(i) + 3} y={P.top + 20} fontSize="10" fill="#d4d4d8">{label}</text>
            </g>
          );
        })}

      {/* aktueller Kurs */}
      {layers.price && endIdx === N - 1 && level("now", candles[n - 1].close, Math.max(0, n - 4), n - 1, "#ffffff", "Jetzt")}

      {/* Was-wäre-wenn: Stop + Ziel für beide Richtungen, solange auf den Ausbruch gewartet wird */}
      {previews.map((pv) => {
        const e0 = clampIdx(pv.times.entry_start);
        const f = clampIdx(pv.times.flat_at);
        const x0 = x(e0) - step / 2;
        const w = Math.max(step, x(f) - x(e0) + step);
        const dirLabel = pv.dir === "long" ? "Long ▲" : "Short ▼";
        if (pv.tooWide) {
          return (
            <text key={pv.key} x={x0 + 4} y={y(pv.entry) + (pv.dir === "long" ? -6 : 14)} fontSize="10" fill="#d4d4d8" fillOpacity="0.8">
              {dirLabel}: Stop {pv.stopPips} Pips &gt; {pv.maxStop} → kein Trade
            </text>
          );
        }
        const rect = (a: number, b: number, color: string) => (
          <rect x={x0} width={w} y={Math.min(y(a), y(b))} height={Math.abs(y(a) - y(b))} fill={color} fillOpacity="0.07"
            stroke={color} strokeOpacity="0.35" strokeDasharray="3 3" />
        );
        const ty = y(pv.target) + (pv.dir === "long" ? 12 : -5);
        return (
          <g key={pv.key}>
            {rect(pv.entry, pv.target, "#34d399")}
            {rect(pv.entry, pv.stop, "#f87171")}
            <text x={x0 + 4} y={ty} fontSize="10" fill="#6ee7b7" fillOpacity="0.9">
              {dirLabel}: Ziel ≈ {pv.target.toFixed(digits)} (+{pv.targetR} R)
            </text>
            <text x={x0 + 4} y={y(pv.stop) + (pv.dir === "long" ? 12 : -5)} fontSize="10" fill="#fca5a5" fillOpacity="0.9">
              {dirLabel}: Stop {pv.stop.toFixed(digits)} (≈ {pv.stopPips} Pips)
            </text>
          </g>
        );
      })}
      </g>

      {/* Preis-Schilder rechts, ohne Überlappung */}
      {renderLabels()}

      {/* Preisachsen: hier ziehen = Höhe ändern (unsichtbare Flächen nur für den Mauszeiger) */}
      <rect x={0} y={P.top} width={P.left} height={plotH} fill="transparent" className="cursor-ns-resize" />
      <rect x={W - P.right} y={P.top} width={P.right} height={plotH} fill="transparent" className="cursor-ns-resize" />

      {/* Fadenkreuz + Tooltip */}
      {layers.crosshair && h && hover != null && (
        <g pointerEvents="none">
          <line x1={x(hover)} x2={x(hover)} y1={P.top} y2={H - P.bottom} stroke="white" strokeOpacity="0.35" />
          <line x1={P.left} x2={W - P.right} y1={y(h.close)} y2={y(h.close)} stroke="white" strokeOpacity="0.2" />
          {(() => {
            const bx = x(hover) + 170 > W - P.right ? x(hover) - 170 : x(hover) + 10;
            return (
              <g>
                <rect x={bx} y={P.top + 6} width="160" height="78" rx="8" fill="#1a0030" fillOpacity="0.92" stroke="white" strokeOpacity="0.15" />
                <text x={bx + 10} y={P.top + 24} fontSize="11" fontWeight="600" fill="white">{fmtDay(h.t)} · {fmtTime(h.t)} {tzShort}</text>
                <text x={bx + 10} y={P.top + 42} fontSize="10.5" fill="white" fillOpacity="0.75">O {h.open.toFixed(digits)}  H {h.high.toFixed(digits)}</text>
                <text x={bx + 10} y={P.top + 58} fontSize="10.5" fill="white" fillOpacity="0.75">L {h.low.toFixed(digits)}  C {h.close.toFixed(digits)}</text>
                <text x={bx + 10} y={P.top + 74} fontSize="10.5" fill={h.close >= h.open ? "#6ee7b7" : "#fca5a5"}>
                  {h.close >= h.open ? "▲" : "▼"} {(((h.close - h.open) / h.open) * 100).toFixed(3)} %
                </text>
              </g>
            );
          })()}
        </g>
      )}
    </svg>
      {snapshot && (
        <p className="text-[11px] text-white/40">
          Yahoo liefert für Forex nur einen Kurs pro Minute – Kerzen sind daraus abgeleitet (Open = Kurs der Minute davor).
          Echte Hochs/Tiefs innerhalb der Minute fehlen.
        </p>
      )}
    </div>
  );
}
