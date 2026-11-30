"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function requestSignIn(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!email || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) redirect("/login?error=invalid_email");
  const supabase = await createClient();
  const origin = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_URL && "https://" + process.env.VERCEL_URL || "http://localhost:3000";
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: origin + "/auth/callback" } });
  if (error) redirect("/login?error=send_failed");
  redirect("/login?sent=1");
}