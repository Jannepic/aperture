import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppShell from "@/app/components/AppShell";
import EvolveWorkbench from "@/app/components/evolve/EvolveWorkbench";

export default async function EvolvePage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  return (
    <AppShell email={claims.email as string | undefined}>
      <EvolveWorkbench />
    </AppShell>
  );
}
