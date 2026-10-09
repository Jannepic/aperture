import GoogleLoginButton from "@/app/components/auth/GoogleLoginButton";
import { ApertureLogo, BrandBackground } from "@/app/components/brand";

const FEATURES = [
  { title: "Strategien in Worten", text: "Beschreib deine Idee – die KI macht daraus eine testbare Strategie." },
  { title: "Backtests", text: "Prüfe sie auf historischen Kursdaten von Indizes, Gold und Forex." },
  { title: "FTMO-Check", text: "Erfahre, ob und warum sie die Challenge bestanden hätte." },
];

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  // Der Callback leitet bei einem Fehler nach /login?error=auth weiter
  const { error } = await searchParams;

  return (
    <main className="relative flex min-h-screen flex-1 items-center justify-center overflow-hidden bg-[#3d0069] px-6 py-16 font-sans text-white">
      <BrandBackground />

      <div className="relative grid w-full max-w-5xl items-center gap-14 lg:grid-cols-[1.15fr_1fr] lg:gap-20">
        {/* Linke Seite: Marke & Features */}
        <section className="text-center lg:text-left">
          <div className="motion-safe:animate-fade-up flex justify-center lg:justify-start">
            <ApertureLogo />
          </div>

          <h1 className="mt-8 bg-gradient-to-r from-white via-fuchsia-200 to-violet-300 bg-clip-text text-6xl font-semibold tracking-tight text-transparent motion-safe:animate-glow-pulse sm:text-7xl">
            Aperture
          </h1>

          <p className="mx-auto mt-5 max-w-md text-lg leading-relaxed text-white/70 motion-safe:animate-fade-up [animation-delay:150ms] lg:mx-0">
            Dein KI-Assistent für Trading-Strategien und FTMO-Challenges.
          </p>

          <ul className="mx-auto mt-10 max-w-md space-y-5 text-left lg:mx-0">
            {FEATURES.map((feature, i) => (
              <li
                key={feature.title}
                className="flex gap-4 motion-safe:animate-fade-up"
                style={{ animationDelay: `${300 + i * 120}ms` }}
              >
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-fuchsia-400/15 text-fuchsia-200 ring-1 ring-fuchsia-300/30">
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.58l7.3-7.3a1 1 0 0 1 1.4 0Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </span>
                <div>
                  <p className="font-medium text-white">{feature.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-white/60">{feature.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* Rechte Seite: Login-Karte */}
        <section className="mx-auto w-full max-w-sm motion-safe:animate-fade-up [animation-delay:250ms]">
          <div className="rounded-3xl border border-white/15 bg-white/[0.07] p-8 shadow-[0_30px_100px_-20px_rgba(0,0,0,0.6)] backdrop-blur-xl sm:p-10">
            <h2 className="text-2xl font-semibold tracking-tight">Willkommen</h2>
            <p className="mt-2 text-sm text-white/60">Melde dich an, um deine Strategien zu testen.</p>

            {error && (
              <div className="mt-6 rounded-xl border border-red-300/30 bg-red-500/15 px-4 py-3 text-sm text-red-100">
                Anmeldung fehlgeschlagen. Bitte versuch es erneut.
              </div>
            )}

            <div className="mt-8">
              <GoogleLoginButton />
            </div>

            <div className="mt-8 flex items-center gap-3 text-xs text-white/40">
              <span className="h-px flex-1 bg-white/15" />
              sicher über Google &amp; Supabase
              <span className="h-px flex-1 bg-white/15" />
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-white/45">
            Nur Backtests &amp; Paper Trading – keine Finanzberatung.
          </p>
        </section>
      </div>
    </main>
  );
}
