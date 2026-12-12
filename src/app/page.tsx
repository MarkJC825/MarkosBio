import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResearchJourney } from "@/components/research-journey";

export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: memberships, error } = await supabase
    .from("organisation_memberships")
    .select("id")
    .eq("user_id", user.id)
    .limit(1);
  if (error || !memberships?.length) redirect("/onboarding");
  return <ResearchJourney />;
}
