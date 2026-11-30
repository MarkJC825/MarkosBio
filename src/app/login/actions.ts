"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function readCredentials(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    redirect("/login?error=invalid_email");
  }
  if (password.length < 8 || password.length > 128) {
    redirect("/login?error=invalid_password");
  }
  return { email, password };
}

export async function signInWithPassword(formData: FormData) {
  const { email, password } = readCredentials(formData);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) redirect("/login?error=credentials");

  const { data: membership, error: membershipError } = await supabase
    .from("organisation_memberships")
    .select("id")
    .eq("user_id", data.user.id)
    .limit(1)
    .maybeSingle();

  if (membershipError) redirect("/login?error=workspace_lookup");
  redirect(membership ? "/programmes" : "/onboarding");
}

export async function signUpWithPassword(formData: FormData) {
  const { email, password } = readCredentials(formData);
  // Controlled first-owner bootstrap only. Public self-service registration stays closed.
  if (email !== "marksserugo15@gmail.com") redirect("/login?error=signup_restricted");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    if (/already registered|already been registered/i.test(error.message)) {
      redirect("/login?error=account_exists");
    }
    redirect("/login?error=signup_failed");
  }
  if (data.session) redirect("/onboarding");
  redirect("/login?notice=confirmation_required");
}
