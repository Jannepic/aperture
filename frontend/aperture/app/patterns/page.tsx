import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppShell from "@/app/components/AppShell";
import PatternWorkbench from "@/app/components/patterns/PatternWorkbench";

export default async function PatternsPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  return (
    <AppShell email={claims.email as string | undefined}>
      <PatternWorkbench />
    </AppShell>
  );
}
