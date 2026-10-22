"use client";

// Jede getestete Variante als Punkt: x = Anzahl Trades (2010–2019), y = t-Wert.
// Gestrichelte Linie = „Zufallsgrenze“: so hoch kommt der beste von N Versuchen rein zufällig (≈ √(2·ln N)).
// Sie steigt mit jeder getesteten Variante – das ist die Mehrfachtest-Falle, sichtbar gemacht.

const W = 720;
const H = 300;
const P = { top: 16, right: 16, bottom: 36, left: 44 };

export default function ScatterPlot({
  points,
  tested,
  running,
  highlight = [],
}: {
  points: [number, number][];
  tested: number;
  running: boolean;
  highlight?: [number, number][];
}) {
  const chance = Math.sqrt(2 * Math.log(Math.max(tested, 2)));
  const xs = points.map((p) => p[0]);
  const ts = points.map((p) => p[1]);
  const xMin = Math.max(30, Math.min(...xs, 100));
  const xMax = Math.max(...xs, 400);
  const yMin = Math.min(-4, ...ts);
  const yMax = Math.max(chance + 0.8, ...ts, 3);
  const lx = (v: number) => Math.log(v);
  // auf 0,1 gerundet: gleiche Zahlen auf Server und Browser (sonst Hydration-Warnung) und kleineres SVG
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const x = (v: number) => r1(P.left + ((lx(v) - lx(xMin)) / (lx(xMax) - lx(xMin) || 1)) * (W - P.left - P.right));
  const y = (v: number) => r1(P.top + (1 - (v - yMin) / (yMax - yMin)) * (H - P.top - P.bottom));
  const xTicks = [50, 100, 200, 400, 800, 1600].filter((v) => v >= xMin && v <= xMax);
  const yTicks = Array.from({ length: 20 }, (_, i) => -16 + i * 2).filter((v) => v >= yMin && v <= yMax);

  return (
    <div className="relative overflow-hidden rounded-xl bg-black/20 ring-1 ring-white/10">
      {running && (
        <div className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-scan bg-gradient-to-r from-transparent via-fuchsia-400/10 to-transparent" />
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="relative h-auto w-full" role="img" aria-label="Getestete Varianten">
        {/* Bereich „positiv“ */}
        <rect x={P.left} y={P.top} width={W - P.left - P.right} height={y(0) - P.top} fill="#34d399" fillOpacity="0.03" />
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={P.left} x2={W - P.right} y1={y(v)} y2={y(v)} stroke="white" strokeOpacity={v === 0 ? 0.25 : 0.06} />
            <text x={P.left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="white" fillOpacity="0.45">{v}</text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={v} x={x(v)} y={H - P.bottom + 18} textAnchor="middle" fontSize="11" fill="white" fillOpacity="0.45">{v}</text>
        ))}
        <text x={W - P.right} y={H - 4} textAnchor="end" fontSize="11" fill="white" fillOpacity="0.5">Trades 2010–2019 →</text>
        <text x={P.left} y={P.top - 4} fontSize="11" fill="white" fillOpacity="0.5">t-Wert ↑</text>

        {/* t = 2 und Zufallsgrenze */}
        <line x1={P.left} x2={W - P.right} y1={y(2)} y2={y(2)} stroke="#e879f9" strokeOpacity="0.35" strokeDasharray="3 4" />
        <text x={W - P.right - 4} y={y(2) - 5} textAnchor="end" fontSize="10.5" fill="#f0abfc" fillOpacity="0.7">t = 2 (einzelner Test)</text>
        <g style={{ transition: "transform 0.6s cubic-bezier(0.22,1,0.36,1)", transform: `translateY(${y(chance) - y(0)}px)` }}>
          <line x1={P.left} x2={W - P.right} y1={y(0)} y2={y(0)} stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="6 4" />
          <text x={W - P.right - 4} y={y(0) - 6} textAnchor="end" fontSize="11" fontWeight="600" fill="#fcd34d">
            Zufallsgrenze t ≈ {chance.toFixed(2).replace(".", ",")} bei {tested.toLocaleString("de-DE")} Versuchen
          </text>
        </g>

        {/* Punkte – neue Punkte poppen auf (stabile keys → nur neue werden animiert) */}
        {points.map(([n, t], i) => (
          <circle
            key={i}
            cx={x(Math.max(n, xMin))}
            cy={y(t)}
            r={t >= 2 ? 2.6 : 1.8}
            fill={t >= 2 ? "#f0abfc" : t >= 0 ? "#c4b5fd" : "#ffffff"}
            fillOpacity={t >= 2 ? 0.95 : t >= 0 ? 0.5 : 0.18}
            className="animate-dot-in"
            style={{ transformOrigin: `${x(Math.max(n, xMin))}px ${y(t)}px` }}
          />
        ))}
        {highlight.map(([n, t], i) => (
          <g key={`h${i}`}>
            <circle cx={x(Math.max(n, xMin))} cy={y(t)} r="7" fill="none" stroke="#fcd34d" strokeWidth="1.5" />
            <text x={x(Math.max(n, xMin)) + 9} y={y(t) + 4} fontSize="10.5" fontWeight="600" fill="#fcd34d">{i + 1}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
