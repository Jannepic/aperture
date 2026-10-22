import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppShell from "@/app/components/AppShell";
import LoginTransition from "@/app/components/LoginTransition";
import HealthButton from "@/app/components/HealthButton";
import WhoAmI from "@/app/components/WhoAmI";
import LivePanel from "@/app/components/live/LivePanel";

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  const fullName: string | undefined = claims.user_metadata?.full_name;
  const firstName = fullName?.split(" ")[0];
  const email = claims.email as string | undefined;

  // Anzahl gespeicherter Strategien (RLS liefert nur die eigenen)
  const { count: strategyCount } = await supabase
    .from("strategies")
    .select("*", { count: "exact", head: true });

  // Anzahl Backtest-Läufe + Ergebnis des letzten Laufs mit Challenge
  const { count: runCount } = await supabase
    .from("backtest_runs")
    .select("*", { count: "exact", head: true });
  const { data: lastRuns } = await supabase
    .from("backtest_runs")
    .select("summary, created_at")
    .not("summary->challenge", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  const lastChallenge = lastRuns?.[0]?.summary?.challenge as
    | { pass_rate: number; n_passed: number; n_failed: number; n_paused: number; n_open: number; preset: string }
    | undefined;

  const stats = [
    {
      label: "Strategien",
      value: String(strategyCount ?? 0),
      hint: strategyCount ? "Im Tab „Strategien“ ansehen" : "Noch keine Strategie angelegt",
    },
    {
      label: "Backtests",
      value: String(runCount ?? 0),
      hint: runCount ? "Im Tab „Backtest“ ansehen" : "Noch kein Backtest gelaufen",
    },
    {
      label: "Challenge bestanden",
      value: lastChallenge ? `${Math.round(lastChallenge.pass_rate * 100)} %` : "–",
      hint: lastChallenge
        ? `Letzter Lauf (${lastChallenge.preset === "ftmo_1step" ? "FTMO 1-Step" : "FTMO 2-Step"}): ${lastChallenge.n_passed} von ${
            lastChallenge.n_passed + lastChallenge.n_failed + lastChallenge.n_paused
          } Starts bestanden`
        : "Wird nach dem ersten Backtest mit Challenge berechnet",
    },
  ];

  const { login, replay } = await searchParams;
  // ?replay=2025-01-14 (z. B. aus der Trade-Tabelle im Backtest) öffnet den Chart im Replay-Modus
  const replayDate = typeof replay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(replay) ? replay : undefined;
  const playIntro = login === "success";

  return (
    <LoginTransition play={playIntro}>
      <AppShell email={email}>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Hallo{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-2 text-white/60">Hier entsteht dein Strategie-Labor.</p>

        <section className="mt-10 grid gap-5 sm:grid-cols-3">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur-xl">
              <p className="text-sm text-white/60">{stat.label}</p>
              <p className="mt-2 text-4xl font-semibold tracking-tight">{stat.value}</p>
              <p className="mt-2 text-xs text-white/40">{stat.hint}</p>
            </div>
          ))}
        </section>

        <LivePanel initialReplayDate={replayDate} />

        <section className="mt-5 grid gap-5 lg:grid-cols-[2fr_1fr]">
          <div className="relative overflow-hidden rounded-2xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/20 to-violet-600/10 p-8 backdrop-blur-xl">
            <h2 className="text-xl font-semibold">Neue Strategie anlegen</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-white/70">
              Beschreib deine Trading-Idee in eigenen Worten. Aperture macht daraus eine Strategie,
              testet sie auf historischen Daten und prüft die FTMO-Regeln.
            </p>
            <Link
              href="/strategies"
              className="mt-6 inline-block rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 transition hover:-translate-y-0.5 hover:shadow-[0_14px_40px_-8px_rgba(232,121,249,0.7)]"
            >
              Zu den Strategien →
            </Link>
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
      </AppShell>
    </LoginTransition>
  );
}
