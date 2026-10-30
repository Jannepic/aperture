"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Dashboard" },
  { href: "/heute", label: "Heute" },
  { href: "/strategies", label: "Strategien" },
  { href: "/backtests", label: "Backtest" },
  { href: "/patterns", label: "Muster" },
  { href: "/search", label: "Suche" },
  { href: "/evolve", label: "Evolution" },
  { href: "/signals", label: "Copy-Check" },
];

export default function NavTabs() {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1 rounded-xl bg-white/5 p-1 ring-1 ring-white/10">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`rounded-lg px-3 py-1.5 text-sm transition ${
              active ? "bg-white/15 font-medium text-white" : "text-white/60 hover:text-white"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
