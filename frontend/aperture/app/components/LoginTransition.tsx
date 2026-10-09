"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApertureShape } from "@/app/components/brand";

const DURATION_MS = 1600;

export default function LoginTransition({
  play,
  children,
}: {
  play: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [done, setDone] = useState(!play);

  useEffect(() => {
    if (!play) return;
    const timer = setTimeout(() => {
      setDone(true);
      router.replace("/", { scroll: false });
    }, DURATION_MS);
    return () => clearTimeout(timer);
  }, [play, router]);

  return (
    <>
      <div className={play ? "motion-safe:animate-dashboard-in" : undefined}>{children}</div>

      {!done && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#3d0069] motion-safe:animate-overlay-out motion-reduce:hidden"
          aria-hidden="true"
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(232,121,249,0.35),transparent_60%)]" />
          <svg
            viewBox="0 0 48 48"
            className="relative h-28 w-28 text-fuchsia-200 motion-safe:animate-zoom-through"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <ApertureShape />
          </svg>
        </div>
      )}
    </>
  );
}
