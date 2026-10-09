import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ApertureLogo, BrandBackground } from "@/app/components/brand";
import LoginTransition from "@/app/components/LoginTransition";
import LogoutButton from "@/app/components/auth/LogoutButton";
import HealthButton from "@/app/components/HealthButton";
import WhoAmI from "@/app/components/WhoAmI";

const STATS = [
  { label: "Strategien", value: "0", hint: "Noch keine Strategie angelegt" },
  { label: "Backtests", value: "0", hint: "Noch kein Backtest gelaufen" },
  { label: "FTMO bestanden", value: "–", hint: "Wird nach dem ersten Backtest berechnet" },
];

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  const fullName: string | undefined = claims.user_metadata?.full_name;
  const firstName = fullName?.split(" ")[0];
  const email = claims.email as string | undefined;

  const { login } = await searchParams;
  const playIntro = login === "success";

  return (
    <LoginTransition play={playIntro}>
      <div className="relative min-h-screen overflow-hidden bg-[#3d0069] font-sans text-white">
        <BrandBackground showAperture={false} />
        <header className="relative border-b border-white/10 bg-white/[0.03] backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <div className="flex items-center gap-3">
              <ApertureLogo size="sm" />
              <span className="text-lg font-semibold tracking-tight">Aperture</span>
            </div>
            <div className="flex items-center gap-4">
              <span className="hidden text-sm text-white/60 sm:inline">{email}</span>
              <LogoutButton />
            </div>
          </div>
        </header>

        <main className="relative mx-auto max-w-6xl px-6 py-12">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Hallo{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-2 text-white/60">Hier entsteht dein Strategie-Labor.</p>

          <section className="mt-10 grid gap-5 sm:grid-cols-3">
            {STATS.map((stat) => (
              <div
                key={stat.label}
                className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur-xl"
              >
                <p className="text-sm text-white/60">{stat.label}</p>
                <p className="mt-2 text-4xl font-semibold tracking-tight">{stat.value}</p>
                <p className="mt-2 text-xs text-white/40">{stat.hint}</p>
              </div>
            ))}
          </section>

          <section className="mt-5 grid gap-5 lg:grid-cols-[2fr_1fr]">
            <div className="relative overflow-hidden rounded-2xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/20 to-violet-600/10 p-8 backdrop-blur-xl">
              <h2 className="text-xl font-semibold">Neue Strategie testen</h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-white/70">
                Beschreib deine Trading-Idee in eigenen Worten. Aperture macht daraus eine Strategie,
                testet sie auf historischen Daten und prüft die FTMO-Regeln.
              </p>
              <button
                disabled
                className="mt-6 rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 opacity-60"
              >
                Kommt bald
              </button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur-xl">
              <h2 className="font-semibold">System-Status</h2>
              <p className="mt-1 text-xs text-white/50">Verbindung und Anmeldung am FastAPI-Backend</p>
              <div className="mt-6 space-y-4">
                <HealthButton />
                <div className="h-px bg-white/10" />
                <WhoAmI />
              </div>
            </div>
          </section>

          <p className="mt-12 text-center text-xs text-white/40">
            Nur Backtests &amp; Paper Trading – keine Finanzberatung.
          </p>
        </main>
      </div>
    </LoginTransition>
  );
}
