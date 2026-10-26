import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppShell from "@/app/components/AppShell";
import LoginTransition from "@/app/components/LoginTransition";
import Dashboard from "@/app/components/dashboard/Dashboard";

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
      <AppShell email={email}>
        <Dashboard firstName={firstName} />
      </AppShell>
    </LoginTransition>
  );
}
