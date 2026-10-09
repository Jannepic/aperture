export function ApertureShape() {
  return (
    <>
      <circle cx="24" cy="24" r="21" />
      <polygon points="33,24 28.5,31.8 19.5,31.8 15,24 19.5,16.2 28.5,16.2" />
      <line x1="33" y1="24" x2="37.5" y2="40.1" />
      <line x1="28.5" y1="31.8" x2="16.8" y2="43.7" />
      <line x1="19.5" y1="31.8" x2="3.3" y2="27.7" />
      <line x1="15" y1="24" x2="10.5" y2="7.9" />
      <line x1="19.5" y1="16.2" x2="31.2" y2="4.3" />
      <line x1="28.5" y1="16.2" x2="44.7" y2="20.4" />
    </>
  );
}

export function ApertureLogo({ size = "lg" }: { size?: "sm" | "lg" }) {
  const box = size === "lg" ? "h-16 w-16 rounded-2xl" : "h-9 w-9 rounded-xl";
  const icon = size === "lg" ? "h-10 w-10" : "h-6 w-6";

  return (
    <div
      className={`flex items-center justify-center bg-white/10 shadow-[0_0_40px_-5px_rgba(232,121,249,0.6)] ring-1 ring-white/20 backdrop-blur ${box}`}
    >
      <svg
        viewBox="0 0 48 48"
        className={`text-fuchsia-200 ${icon}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <ApertureShape />
      </svg>
    </div>
  );
}

export function BrandBackground({ showAperture = true }: { showAperture?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {}
      <div className="absolute -left-32 -top-32 h-[560px] w-[560px] rounded-full bg-fuchsia-500/30 blur-[120px] motion-safe:animate-float" />
      <div className="absolute -bottom-40 -right-24 h-[620px] w-[620px] rounded-full bg-violet-500/25 blur-[140px] motion-safe:animate-float [animation-delay:-6s]" />
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff0d_1px,transparent_1px),linear-gradient(to_bottom,#ffffff0d_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" />
      {showAperture && (
        <svg
          viewBox="0 0 48 48"
          className="absolute left-1/2 top-1/2 h-[900px] w-[900px] -translate-x-1/2 -translate-y-1/2 text-white/[0.04] motion-safe:animate-spin-slow"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.3"
        >
          <ApertureShape />
        </svg>
      )}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(20,0,35,0.7)_100%)]" />
    </div>
  );
}
