"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function createWorkspace(formData: FormData) {
  const name = String(formData.get("name") || "").trim();
  if (name.length < 2 || name.length > 120) redirect("/onboarding?error=invalid_name");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await supabase.rpc("create_organisation_for_current_user", { organisation_name: name });
  if (error) redirect("/onboarding?error=workspace_failed");
  redirect("/programmes");
}