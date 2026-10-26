"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export type ActiveStrategy = {
  strategy_id: string;
  activated_at: string;
  account_size: number;
  strategies: {
    id: string;
    name: string;
    spec: Record<string, unknown>;
    created_at: string;
  };
};

type State = { status: "loading" } | { status: "none" } | { status: "ok"; data: ActiveStrategy };

export function useActiveStrategy(): State {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    apiFetch("/system/status")
      .then((r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((data) => {
        setState(data ? { status: "ok", data } : { status: "none" });
      })
      .catch(() => setState({ status: "none" }));
  }, []);

  return state;
}
