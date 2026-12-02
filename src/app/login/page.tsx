import Link from "next/link";
import { signInWithPassword } from "./actions";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const messages: Record<string, string> = {
  invalid_email: "Enter a valid email address.",
  invalid_password: "Use a password between 8 and 128 characters.",
  credentials: "The email or password is incorrect.",
  workspace_lookup: "You signed in, but we could not check your workspace membership. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data: membership } = await supabase.from("organisation_memberships").select("id").eq("user_id", user.id).limit(1).maybeSingle();
    redirect(membership ? "/programmes" : "/onboarding");
  }
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span>MB</span><div><b>MARKOS BIO</b><small>DISCOVERY OS</small></div></div>
        <div className="auth-eyebrow">SECURE RESEARCH WORKSPACE</div>
        <h1>Sign in to your workspace.</h1>
        <p>Use your email address and password to access your discovery programmes, molecular records and research evidence.</p>
        <form action={signInWithPassword}>
          <label htmlFor="signin-email">Email address</label>
          <input id="signin-email" name="email" type="email" autoComplete="email" placeholder="you@organisation.org" required />
          <label htmlFor="signin-password">Password</label>
          <input id="signin-password" name="password" type="password" autoComplete="current-password" minLength={8} required />
          <button type="submit">Sign in <span>→</span></button>
        </form>
        {params.error && <div className="auth-error">{messages[params.error] || "Authentication failed. Please try again."}</div>}
        <div className="auth-legal">Accounts are provisioned by the platform administrator. Use a unique password. Workspace access is governed by organisation membership and research permissions.</div>
        <Link href="/" className="back-link">← Back to platform overview</Link>
      </section>
    </main>
  );
}
