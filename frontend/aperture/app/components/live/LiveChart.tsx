"use client";

import { useMemo, useRef, useState } from "react";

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
};

export type ChartRange = "session" | "1d" | "3d" | "all";
export type ChartTimeframe = 5 | 15 | 60;

const ms = (iso: string) => new Date(iso).getTime();
const HOUR = 3_600_000;

// 5-Minuten-Kerzen zu größeren Kerzen zusammenfassen (15 Min, 1 Std)
function aggregate(candles: LiveCandle[], minutes: ChartTimeframe): (LiveCandle & { t: number })[] {
  const size = minutes * 60_000;
  const out: (LiveCandle & { t: number })[] = [];
  for (const c of candles) {
    const t = Math.floor(ms(c.time) / size) * size;
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    } else {
      out.push({ ...c, t, time: new Date(t).toISOString() });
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
}: {
  candles: LiveCandle[];
  sessions: LiveSession[];
  symbol: string;
  timezone: string;
  range: ChartRange;
  timeframe: ChartTimeframe;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  // 1. Zeitraum wählen, 2. Kerzengröße anwenden
  const candles = useMemo(() => {
    if (!raw.length) return [];
    const end = ms(raw[raw.length - 1].time);
    const focus = sessions.find((s) => s.times)?.times;
    let from = -Infinity;
    let to = Infinity;
    if (range === "session") {
      from = focus ? ms(focus.range_start) - 0.5 * HOUR : end - 12 * HOUR;
      to = focus ? ms(focus.flat_at) + 1.5 * HOUR : Infinity;
    } else if (range === "1d") from = end - 24 * HOUR;
    else if (range === "3d") from = end - 72 * HOUR;
    return aggregate(raw.filter((c) => ms(c.time) >= from && ms(c.time) <= to), timeframe);
  }, [raw, sessions, range, timeframe]);

  if (candles.length < 2) {
    return <p className="py-16 text-center text-sm text-white/50">Keine Kerzen in diesem Ausschnitt.</p>;
  }

  const W = 960;
  const H = 380;
  const P = { top: 16, right: 104, bottom: 40, left: 64 };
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

  // Preis-Skala (Kerzen + sichtbare Linien)
  const levels = sessions.flatMap((s) => {
    if (!s.times || (idx(s.times.range_start) === null && idx(s.times.flat_at) === null)) return [];
    const l = s.levels ?? {};
    return s.trade ? [l.range_high, l.range_low, s.trade.stop, s.trade.target] : [l.range_high, l.range_low, l.long_trigger, l.short_trigger];
  }).filter((v): v is number => v != null);
  const prices = [...candles.flatMap((c) => [c.high, c.low]), ...levels];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const pad = (max - min) * 0.06 || 0.0005;
  const lo = min - pad;
  const hi = max + pad;
  const y = (p: number) => P.top + (1 - (p - lo) / (hi - lo)) * (H - P.top - P.bottom);
  const cw = Math.max(1, step * 0.68);
  const digits = symbol.endsWith("JPY") ? 3 : 5;
  const priceTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 5);

  // X-Achse: Abstand der Beschriftung so wählen, dass ~8 Marken entstehen
  const spanHours = (last - first) / HOUR;
  const hourStep = [1, 2, 3, 4, 6, 12, 24].find((h) => spanHours / h <= 9) ?? 24;
  const fmtTime = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: timezone });
  const fmtDay = (t: number) => new Date(t).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: timezone });
  const localHour = (t: number) => Number(new Date(t).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: timezone }));
  const dayOf = (t: number) => new Date(t).toLocaleDateString("de-DE", { timeZone: timezone });
  const ticks: { i: number; time: string; day?: string }[] = [];
  candles.forEach((c, i) => {
    const prev = candles[i - 1];
    const newDay = !prev || dayOf(c.t) !== dayOf(prev.t);
    const onGrid = new Date(c.t).getUTCMinutes() === 0 && localHour(c.t) % hourStep === 0;
    if (onGrid || (newDay && i > 0)) {
      if (ticks.length && i - ticks[ticks.length - 1].i < 4) return; // Überlappung vermeiden
      ticks.push({ i, time: fmtTime(c.t), day: newDay || i === 0 || localHour(c.t) === 0 ? fmtDay(c.t) : undefined });
    }
  });

  const level = (key: string, v: number | undefined, from: number, to: number, color: string, label: string, dash?: string) =>
    v == null ? null : (
      <g key={key}>
        <line x1={x(from)} x2={x(to)} y1={y(v)} y2={y(v)} stroke={color} strokeWidth="1.3" strokeDasharray={dash} />
        <rect x={W - P.right + 4} y={y(v) - 8} width={P.right - 6} height="16" rx="4" fill={color} fillOpacity="0.18" />
        <text x={W - P.right + 9} y={y(v) + 4} fontSize="10.5" fill={color}>{label} {v.toFixed(digits)}</text>
      </g>
    );

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.floor((px - P.left) / step);
    setHover(i >= 0 && i < n ? i : null);
  }

  const h = hover != null ? candles[hover] : null;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full cursor-crosshair select-none"
      role="img"
      aria-label={`Kurs-Chart ${symbol}`}
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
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

      {/* Zonen der Sessions */}
      {sessions.map((s) => {
        if (!s.times) return null;
        const r0 = idx(s.times.range_start), r1 = idx(s.times.range_end);
        const e0 = idx(s.times.entry_start), e1 = idx(s.times.entry_end), f = idx(s.times.flat_at);
        const l = s.levels ?? {};
        return (
          <g key={`zone-${s.session}`}>
            {r0 != null && r1 != null && l.range_high != null && l.range_low != null && (
              <rect x={x(r0) - step / 2} width={x(r1) - x(r0) + step} y={y(l.range_high)} height={y(l.range_low) - y(l.range_high)}
                fill="#e879f9" fillOpacity="0.12" stroke="#e879f9" strokeOpacity="0.5" rx="2" />
            )}
            {e0 != null && e1 != null && (
              <rect x={x(e0) - step / 2} width={Math.max(step, x(e1) - x(e0))} y={P.top} height={H - P.top - P.bottom} fill="white" fillOpacity="0.05" />
            )}
            {f != null && (
              <>
                <line x1={x(f)} x2={x(f)} y1={P.top} y2={H - P.bottom} stroke="#fbbf24" strokeOpacity="0.7" strokeDasharray="4 4" />
                <text x={x(f) + 4} y={P.top + 12} fontSize="10" fill="#fbbf24" fillOpacity="0.85">flat</text>
              </>
            )}
          </g>
        );
      })}

      {/* Kerzen */}
      {candles.map((c, i) => {
        const color = c.close >= c.open ? "#34d399" : "#f87171";
        return (
          <g key={c.t} opacity={hover == null || hover === i ? 1 : 0.85}>
            <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="1" />
            <rect x={x(i) - cw / 2} width={cw} y={y(Math.max(c.open, c.close))}
              height={Math.max(0.8, Math.abs(y(c.open) - y(c.close)))} fill={color} rx={cw > 4 ? 1 : 0} />
          </g>
        );
      })}

      {/* Linien und Trade */}
      {sessions.map((s) => {
        if (!s.times) return null;
        const start = idx(s.times.range_start) ?? 0;
        const endRaw = idx(s.times.flat_at);
        const end = Math.min(n - 1, (endRaw ?? n - 1) + Math.round(60 / timeframe));
        const l = s.levels ?? {};
        const t = s.trade;
        const ei = t ? idx(t.entry_time) : null;
        const xi = t?.exit_time ? idx(t.exit_time) : null;
        return (
          <g key={`lines-${s.session}`}>
            {level("h", l.range_high, start, end, "#e879f9", "Hoch")}
            {level("l", l.range_low, start, end, "#e879f9", "Tief")}
            {!t && level("lt", l.long_trigger, start, end, "#6ee7b7", "Long ▲", "2 3")}
            {!t && level("st", l.short_trigger, start, end, "#fca5a5", "Short ▼", "2 3")}
            {t && level("sl", t.stop, ei ?? start, end, "#f87171", "Stop", "6 3")}
            {t && level("tp", t.target, ei ?? start, end, "#34d399", "Ziel", "6 3")}
            {t && ei != null && xi != null && t.exit_price != null && (
              <line x1={x(ei)} y1={y(t.entry_price)} x2={x(xi)} y2={y(t.exit_price)} stroke="white" strokeOpacity="0.7" strokeDasharray="3 3" />
            )}
            {t && ei != null && <circle cx={x(ei)} cy={y(t.entry_price)} r="5" fill="white" stroke="#3d0069" strokeWidth="2" />}
            {t && xi != null && t.exit_price != null && <rect x={x(xi) - 4} y={y(t.exit_price) - 4} width="8" height="8" fill="white" />}
          </g>
        );
      })}

      {/* aktueller Kurs */}
      {level("now", candles[n - 1].close, Math.max(0, n - 4), n - 1, "#ffffff", "Jetzt")}

      {/* Fadenkreuz + Tooltip */}
      {h && hover != null && (
        <g pointerEvents="none">
          <line x1={x(hover)} x2={x(hover)} y1={P.top} y2={H - P.bottom} stroke="white" strokeOpacity="0.35" />
          <line x1={P.left} x2={W - P.right} y1={y(h.close)} y2={y(h.close)} stroke="white" strokeOpacity="0.2" />
          {(() => {
            const bx = x(hover) + 170 > W - P.right ? x(hover) - 170 : x(hover) + 10;
            return (
              <g>
                <rect x={bx} y={P.top + 6} width="160" height="78" rx="8" fill="#1a0030" fillOpacity="0.92" stroke="white" strokeOpacity="0.15" />
                <text x={bx + 10} y={P.top + 24} fontSize="11" fontWeight="600" fill="white">{fmtDay(h.t)} · {fmtTime(h.t)}</text>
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
  );
}
