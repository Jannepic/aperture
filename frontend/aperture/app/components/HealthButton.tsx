"use client";

import { useState } from "react";

type Status = "idle" | "loading" | "ok" | "error";

const LABEL: Record<Status, string> = {
  idle: "Noch nicht geprüft",
  loading: "Prüfe …",
  ok: "Verbunden",
  error: "Nicht erreichbar",
};

const DOT: Record<Status, string> = {
  idle: "bg-white/40",
  loading: "bg-amber-300 animate-pulse",
  ok: "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]",
  error: "bg-red-400",
};

export default function HealthButton() {
  const [status, setStatus] = useState<Status>("idle");

  async function handleClick() {
    setStatus("loading");
    try {
      const res = await fetch(process.env.NEXT_PUBLIC_API_URL + "/health");
      const data = await res.json();
      setStatus(res.ok && data.status === "ok" ? "ok" : "error");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-2.5 text-sm text-white/80">
        <span className={`h-2.5 w-2.5 rounded-full ${DOT[status]}`} />
        Backend: {LABEL[status]}
      </div>
      <button
        onClick={handleClick}
        disabled={status === "loading"}
        className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/15 disabled:opacity-60"
      >
        Prüfen
      </button>
    </div>
  );
}
