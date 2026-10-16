"use client";

// Schlanker Linien-Chart als SVG – ohne Zusatz-Bibliothek
export default function EquityChart({
  points,
  baseline,
  format,
}: {
  points: { date: string; value: number }[];
  baseline: number; // z. B. 0 R oder Startkapital
  format: (v: number) => string;
}) {
  if (points.length < 2) {
    return <p className="py-16 text-center text-sm text-white/50">Zu wenige Datenpunkte für eine Kurve.</p>;
  }

  const W = 800;
  const H = 260;
  const PAD = { top: 16, right: 16, bottom: 28, left: 72 };
  const values = points.map((p) => p.value);
  const min = Math.min(baseline, ...values);
  const max = Math.max(baseline, ...values);
  const span = max - min || 1;

  const x = (i: number) => PAD.left + (i / (points.length - 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - min) / span) * (H - PAD.top - PAD.bottom);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${y(baseline).toFixed(1)} L${x(0).toFixed(1)},${y(baseline).toFixed(1)} Z`;
  const last = values[values.length - 1];
  const positive = last >= baseline;
  const color = positive ? "#34d399" : "#f87171";

  const firstYear = points[0].date.slice(0, 4);
  const lastYear = points[points.length - 1].date.slice(0, 4);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Equity-Kurve">
      <defs>
        <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Achsenbeschriftung */}
      {[max, (max + min) / 2, min].map((v) => (
        <g key={v}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="white" strokeOpacity="0.08" />
          <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="white" fillOpacity="0.5">
            {format(v)}
          </text>
        </g>
      ))}
      {/* Nulllinie / Startkapital */}
      <line
        x1={PAD.left} x2={W - PAD.right} y1={y(baseline)} y2={y(baseline)}
        stroke="white" strokeOpacity="0.35" strokeDasharray="4 4"
      />
      <text x={PAD.left} y={H - 8} fontSize="11" fill="white" fillOpacity="0.5">{firstYear}</text>
      <text x={W - PAD.right} y={H - 8} textAnchor="end" fontSize="11" fill="white" fillOpacity="0.5">{lastYear}</text>

      <path d={area} fill="url(#equityFill)" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
