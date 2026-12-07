import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const KEYS = new Set([
  "diseaseInvestigations","organisationMembers","programmeAssignments","programmeGovernance",
  "programmeMilestones","programmeReviews","stageGates","programmes","targets","compounds",
  "evidence","experiments","assayObservations","screenJobs","candidateAssessments",
  "evidenceLinks","recordVersions","auditEvents","molecularAnalyses","compoundLibraries",
  "libraryMembers","libraryVersions"
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function context() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in to access the shared research workspace.", status: 401 as const };
  const { data, error } = await supabase.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (error || !data?.length) return { error: "No research workspace is linked to this account.", status: 403 as const };
  if (data.length !== 1) return { error: "Select one active research workspace before syncing.", status: 409 as const };
  const membership = data[0] as { organisation_id: string; role: string };
  return { supabase, user, organisationId: membership.organisation_id, role: membership.role };
}

export async function GET() {
  const c = await context();
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: c.status });
  const db = c.supabase as any;
  const { data, error } = await db.from("workspace_store_records")
    .select("entity_key,record_key,payload,updated_at")
    .eq("organisation_id", c.organisationId).eq("is_deleted", false)
    .order("updated_at", { ascending: true }).limit(5000);
  if (error) return NextResponse.json({ error: "Could not load shared workspace records." }, { status: 500 });
  return NextResponse.json({ records: data ?? [], organisationId: c.organisationId });
}

export async function POST(request: Request) {
  const c = await context();
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: c.status });
  if (!["owner","admin","principal_investigator","researcher"].includes(c.role)) {
    return NextResponse.json({ error: "Your workspace role cannot modify research records." }, { status: 403 });
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 2_000_000) return NextResponse.json({ error: "Workspace update exceeds 2 MB." }, { status: 413 });
  let body: any;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }
  const records = Array.isArray(body?.records) ? body.records : [];
  const deleted = Array.isArray(body?.deleted) ? body.deleted : [];
  if (records.length + deleted.length > 1000) return NextResponse.json({ error: "Submit no more than 1000 changes per request." }, { status: 413 });
  const rows: Record<string, unknown>[] = [];
  for (const item of records) {
    if (!item || !KEYS.has(item.entity_key) || typeof item.record_key !== "string" ||
      !item.record_key.length || item.record_key.length > 160 || !item.payload ||
      typeof item.payload !== "object" || Array.isArray(item.payload)) {
      return NextResponse.json({ error: "A workspace record has an invalid key or payload. No changes were saved." }, { status: 400 });
    }
    const programmeId = typeof item.programme_id === "string" && UUID.test(item.programme_id) ? item.programme_id : null;
    rows.push({ organisation_id: c.organisationId, entity_key: item.entity_key, record_key: item.record_key,
      programme_id: programmeId, payload: item.payload, created_by: c.user.id, is_deleted: false });
  }
  for (const item of deleted) {
    if (!item || !KEYS.has(item.entity_key) || typeof item.record_key !== "string" ||
      !item.record_key.length || item.record_key.length > 160) {
      return NextResponse.json({ error: "A deleted-record reference is invalid." }, { status: 400 });
    }
    rows.push({ organisation_id: c.organisationId, entity_key: item.entity_key, record_key: item.record_key,
      payload: { _deleted: true }, created_by: c.user.id, is_deleted: true });
  }
  if (!rows.length) return NextResponse.json({ accepted: 0 });
  const db = c.supabase as any;
  const { error } = await db.from("workspace_store_records")
    .upsert(rows, { onConflict: "organisation_id,programme_id,entity_key,record_key" });
  if (error) return NextResponse.json({ error: "Could not save the workspace update. Check your access and retry." }, { status: 500 });
  return NextResponse.json({ accepted: rows.length });
}
