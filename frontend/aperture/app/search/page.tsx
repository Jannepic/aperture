import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppShell from "@/app/components/AppShell";
import SearchWorkbench from "@/app/components/search/SearchWorkbench";

export default async function SearchPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  return (
    <AppShell email={claims.email as string | undefined}>
      <SearchWorkbench />
    </AppShell>
  );
}
