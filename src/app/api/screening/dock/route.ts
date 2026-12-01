import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 30;
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const EXECUTION_ROLES = ["owner", "admin", "principal_investigator", "researcher"];

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Sign in before submitting a docking job." }, { status: 401 });
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("organisation_memberships")
    .select("organisation_id,role")
    .eq("user_id", user.id);
  if (membershipError || !memberships?.length) {
    return NextResponse.json({ error: "An authorised research workspace is required." }, { status: 403 });
  }
  const membershipRows = memberships as unknown as Array<{ organisation_id: string; role: string }>;
  if (membershipRows.length !== 1) {
    return NextResponse.json({ error: "Select one active research workspace before docking." }, { status: 409 });
  }
  if (!EXECUTION_ROLES.includes(String(membershipRows[0].role))) {
    return NextResponse.json({ error: "Your workspace role cannot submit docking jobs." }, { status: 403 });
  }

  const upstream = process.env.DOCKING_SERVICE_URL;
  const token = process.env.DOCKING_SERVICE_TOKEN;
  if (!upstream || !token) {
    return NextResponse.json({ error: "Docking engine is not connected. Configure DOCKING_SERVICE_URL and DOCKING_SERVICE_TOKEN in the server environment." }, { status: 503 });
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "Request exceeds the 4 MB web-proxy limit. Use the durable worker for larger prepared structures." }, { status: 413 });
  }

  let body: unknown;
  try { body = JSON.parse(raw); }
  catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }

  try {
    const response = await fetch(new URL("/v1/dock", upstream), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(25000)
    });
    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json({
      error: "Docking request timed out or the engine could not be reached. Check job status before retrying; do not blindly resubmit."
    }, { status: 504 });
  }
}
