import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppShell from "@/app/components/AppShell";
import JournalWorkbench from "@/app/components/journal/JournalWorkbench";

export default async function JournalPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  return (
    <AppShell email={claims.email as string | undefined}>
      <JournalWorkbench />
    </AppShell>
  );
}
