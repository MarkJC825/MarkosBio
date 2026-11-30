import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createWorkspace } from "./actions";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  return <main className="auth-page"><section className="auth-card"><div className="auth-brand"><span>MB</span><div><b>MARKOS BIO</b><small>DISCOVERY OS</small></div></div><div className="auth-eyebrow">WORKSPACE SETUP · STEP 01</div><h1>Create your research workspace.</h1><p>Set up the organisation that will own your programmes, compounds and research records.</p><form action={createWorkspace}><label htmlFor="name">Organisation or workspace name</label><input id="name" name="name" minLength={2} maxLength={120} placeholder="e.g. MARKOS BIO" required/><button type="submit">Create workspace <span>→</span></button></form>{params.error && <div className="auth-error">Workspace creation failed. Please check the database migration and try again.</div>}<div className="auth-legal">You will become the workspace owner. You can invite collaborators after setup.</div></section></main>;
}