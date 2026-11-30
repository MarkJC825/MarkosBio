import Link from "next/link";
import { signInWithPassword, signUpWithPassword } from "./actions";

const messages: Record<string, string> = {
  invalid_email: "Enter a valid email address.",
  invalid_password: "Use a password between 8 and 128 characters.",
  credentials: "The email or password is incorrect.",
  workspace_lookup: "You signed in, but we could not check your workspace membership. Please try again.",
  account_exists: "An account already exists for this email. Sign in instead.",
  signup_restricted: "Initial account setup is restricted to the designated workspace owner.",
  signup_failed: "We could not create the account. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span>MB</span><div><b>MARKOS BIO</b><small>DISCOVERY OS</small></div></div>
        <div className="auth-eyebrow">SECURE RESEARCH WORKSPACE</div>
        <h1>Sign in to your workspace.</h1>
        <p>Use your email address and password to access your discovery programmes, molecular records and research evidence.</p>
        {params.notice === "confirmation_required" && <div className="auth-success">Your account request was received, but this project currently requires email confirmation. Email delivery must be configured before this signup can be completed. For the initial owner setup, email confirmation needs to be disabled temporarily in Supabase Auth settings.</div>}
        <form action={signInWithPassword}>
          <label htmlFor="signin-email">Email address</label>
          <input id="signin-email" name="email" type="email" autoComplete="email" placeholder="you@organisation.org" required />
          <label htmlFor="signin-password">Password</label>
          <input id="signin-password" name="password" type="password" autoComplete="current-password" minLength={8} required />
          <button type="submit">Sign in <span>→</span></button>
        </form>
        <div className="auth-divider">NEW TO MARKOS BIO?</div>
        <form action={signUpWithPassword}>
          <label htmlFor="signup-email">Create account · Email address</label>
          <input id="signup-email" name="email" type="email" autoComplete="email" placeholder="you@organisation.org" required />
          <label htmlFor="signup-password">Create password</label>
          <input id="signup-password" name="password" type="password" autoComplete="new-password" minLength={8} placeholder="At least 8 characters" required />
          <button type="submit" className="auth-secondary-button">Create account <span>→</span></button>
        </form>
        {params.error && <div className="auth-error">{messages[params.error] || "Authentication failed. Please try again."}</div>}
        <div className="auth-legal">Use a unique password. Workspace access is governed by organisation membership and research permissions.</div>
        <Link href="/" className="back-link">← Back to platform overview</Link>
      </section>
    </main>
  );
}
