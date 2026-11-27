"use client";

import { useMemo, useState } from "react";

interface JournalEntry {
  id: string;
  traded_at: string;
  pnl: number | null;
  symbol: string;
  direction: "long" | "short";
}

interface DayData {
  pnl: number;
  trades: number;
}

const WEEKDAYS = ["MO", "DI", "MI", "DO", "FR", "SA", "SO"];

function toLocalDate(isoStr: string): string {
  const d = new Date(isoStr);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function JournalCalendar({ entries, filter = "Alle" }: { entries: JournalEntry[]; filter?: string }) {
  const [viewDate, setViewDate] = useState(() => new Date());

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const filtered = useMemo(
    () => (filter === "Alle" ? entries : entries.filter((e) => e.symbol === filter)),
    [entries, filter],
  );

  const dayMap = useMemo(() => {
    const map: Record<string, DayData> = {};
    for (const e of filtered) {
      const key = toLocalDate(e.traded_at);
      if (!map[key]) map[key] = { pnl: 0, trades: 0 };
      map[key].trades += 1;
      if (e.pnl != null) map[key].pnl += e.pnl;
    }
    return map;
  }, [filtered]);

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();

  // Monday = 0, Sunday = 6
  let startOffset = firstDay.getDay() - 1;
  if (startOffset < 0) startOffset = 6;

  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const monthPnl = Object.entries(dayMap)
    .filter(([key]) => key.startsWith(`${year}-${String(month + 1).padStart(2, "0")}`))
    .reduce((sum, [, d]) => sum + d.pnl, 0);

  const tradingDays = Object.entries(dayMap)
    .filter(([key]) => key.startsWith(`${year}-${String(month + 1).padStart(2, "0")}`))
    .length;

  const today = new Date();
  const isToday = (day: number) =>
    today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;

  const monthLabel = firstDay.toLocaleDateString("de-DE", { month: "long", year: "numeric" });

  function prevMonth() {
    setViewDate(new Date(year, month - 1, 1));
  }
  function nextMonth() {
    setViewDate(new Date(year, month + 1, 1));
  }
  function goToday() {
    setViewDate(new Date());
  }

  return (
    <div className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold capitalize">{monthLabel}</h2>
          <div className="mt-1 flex gap-4 text-sm">
            <span className="text-white/50">
              Monatliche Statistiken{" "}
              <span
                className={`font-semibold ${
                  monthPnl > 0 ? "text-emerald-400" : monthPnl < 0 ? "text-red-400" : "text-white/50"
                }`}
              >
                {monthPnl >= 0 ? "+" : ""}
                {monthPnl.toFixed(2)} $
              </span>
            </span>
            <span className="text-white/50">
              Handelstage <span className="font-semibold text-white">{tradingDays}</span>
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={goToday}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20 transition"
          >
            Heute
          </button>
          <button
            onClick={prevMonth}
            className="rounded-lg bg-white/10 px-2.5 py-1.5 text-sm hover:bg-white/20 transition"
          >
            ‹
          </button>
          <button
            onClick={nextMonth}
            className="rounded-lg bg-white/10 px-2.5 py-1.5 text-sm hover:bg-white/20 transition"
          >
            ›
          </button>
        </div>
      </div>

      {/* Weekday header */}
      <div className="grid grid-cols-7 text-center text-xs font-medium text-white/40">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1">{d}</div>
        ))}
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 gap-px">
        {cells.map((day, i) => {
          if (day === null) {
            return <div key={i} className="aspect-square" />;
          }

          const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const data = dayMap[key];
          const hasData = !!data;
          const pnl = data?.pnl ?? 0;
          const trades = data?.trades ?? 0;

          let bgColor = "";
          if (hasData) {
            bgColor =
              pnl > 0
                ? "bg-emerald-500/15 ring-1 ring-emerald-500/30"
                : pnl < 0
                ? "bg-red-500/15 ring-1 ring-red-500/30"
                : "bg-white/5 ring-1 ring-white/10";
          }

          return (
            <div
              key={i}
              className={`relative aspect-square rounded-lg p-1.5 transition ${bgColor} ${
                isToday(day) ? "ring-2 ring-purple-400" : ""
              }`}
            >
              <span
                className={`text-xs ${
                  isToday(day) ? "font-bold text-purple-300" : "text-white/50"
                }`}
              >
                {day}
              </span>
              {hasData && (
                <div className="absolute bottom-1 left-1.5 right-1.5">
                  <p
                    className={`text-xs font-semibold leading-tight ${
                      pnl > 0 ? "text-emerald-400" : pnl < 0 ? "text-red-400" : "text-white/50"
                    }`}
                  >
                    {pnl >= 0 ? "+" : ""}
                    {pnl.toFixed(pnl > -10 && pnl < 10 ? 2 : 0)} $
                  </p>
                  <p className="text-[10px] text-white/40">{trades} ✦</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
