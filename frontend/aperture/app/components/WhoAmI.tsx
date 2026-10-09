"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type State =
  | { status: "loading" }
  | { status: "ok"; email: string }
  | { status: "unauthorized" }
  | { status: "error" };

// Fragt beim Laden GET /me im Backend ab. Klappt das, hat FastAPI
// den Supabase-Token geprüft und weiß, wer eingeloggt ist.
export default function WhoAmI() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    async function load() {
      try {
        const res = await apiFetch("/me");
        if (res.status === 401 || res.status === 403) {
          setState({ status: "unauthorized" });
          return;
        }
        if (!res.ok) {
          setState({ status: "error" });
          return;
        }
        const data = await res.json();
        setState({ status: "ok", email: data.email });
      } catch {
        setState({ status: "error" });
      }
    }
    load();
  }, []);

  const dot = {
    loading: "bg-amber-300 animate-pulse",
    ok: "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]",
    unauthorized: "bg-red-400",
    error: "bg-red-400",
  }[state.status];

  const text = {
    loading: "Prüfe Anmeldung …",
    ok: state.status === "ok" ? `Angemeldet als ${state.email}` : "",
    unauthorized: "Backend lehnt den Token ab",
    error: "Backend nicht erreichbar",
  }[state.status];

  return (
    <div className="flex items-center gap-2.5 text-sm text-white/80">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <span className="truncate">{text}</span>
    </div>
  );
}
