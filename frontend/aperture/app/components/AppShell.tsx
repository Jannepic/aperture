import { ApertureLogo, BrandBackground } from "@/app/components/brand";
import LogoutButton from "@/app/components/auth/LogoutButton";
import NavTabs from "@/app/components/NavTabs";

// Gemeinsamer Rahmen für alle Seiten nach dem Login: Hintergrund, Kopfzeile mit Tabs, Fußzeile
export default function AppShell({
  email,
  children,
}: {
  email?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#3d0069] font-sans text-white">
      <BrandBackground showAperture={false} />

      <header className="relative border-b border-white/10 bg-white/[0.03] backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <ApertureLogo size="sm" />
            <span className="hidden text-lg font-semibold tracking-tight sm:inline">Aperture</span>
          </div>
          <NavTabs />
          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-white/60 lg:inline">{email}</span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-6xl px-6 py-12">
        {children}
        <p className="mt-12 text-center text-xs text-white/40">
          Nur Backtests &amp; Paper Trading – keine Finanzberatung.
        </p>
      </main>
    </div>
  );
}
