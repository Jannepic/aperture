"use client";

import type { GenHistory } from "./types";

export default function FitnessChart({ history, running }: { history: GenHistory[]; running: boolean }) {
  if (history.length < 2) return null;
  const W = 600, H = 180, PAD = 32;
  const maxT = Math.max(1, ...history.map((h) => h.best_t));
  const x = (i: number) => PAD + (i / (history.length - 1)) * (W - 2 * PAD);
  const y = (v: number) => H - PAD - (v / maxT) * (H - 2 * PAD);
  const bestLine = history.map((h, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(h.best_t).toFixed(1)}`).join("");
  const avgLine = history.map((h, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(h.avg_t).toFixed(1)}`).join("");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 200 }}>
      <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} stroke="rgba(255,255,255,0.1)" />
      <line x1={PAD} x2={PAD} y1={PAD} y2={H - PAD} stroke="rgba(255,255,255,0.1)" />
      <path d={avgLine} fill="none" stroke="rgba(168,85,247,0.4)" strokeWidth={1.5} />
      <path d={bestLine} fill="none" stroke="#e879f9" strokeWidth={2} />
      {running && history.length > 0 && (
        <circle cx={x(history.length - 1)} cy={y(history[history.length - 1].best_t)} r={4} fill="#e879f9">
          <animate attributeName="opacity" values="1;0.3;1" dur="1.2s" repeatCount="indefinite" />
        </circle>
      )}
      <text x={PAD + 4} y={PAD - 4} fontSize={10} fill="rgba(255,255,255,0.4)">t = {maxT.toFixed(1)}</text>
      <text x={W - PAD} y={H - PAD + 14} fontSize={10} fill="rgba(255,255,255,0.4)" textAnchor="end">Gen {history.length}</text>
      <text x={PAD + 4} y={H - PAD + 14} fontSize={10} fill="rgba(255,255,255,0.4)">1</text>
      {/* Legende */}
      <line x1={W - PAD - 120} x2={W - PAD - 100} y1={12} y2={12} stroke="#e879f9" strokeWidth={2} />
      <text x={W - PAD - 96} y={16} fontSize={10} fill="rgba(255,255,255,0.5)">Bester</text>
      <line x1={W - PAD - 55} x2={W - PAD - 35} y1={12} y2={12} stroke="rgba(168,85,247,0.5)" strokeWidth={1.5} />
      <text x={W - PAD - 31} y={16} fontSize={10} fill="rgba(255,255,255,0.5)">Ø</text>
    </svg>
  );
}
