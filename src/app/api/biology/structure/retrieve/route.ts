import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
const accessionPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[0-9]+)?$/i;
async function requireResearcher() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { error: "Sign in to use structure retrieval.", status: 401 as const };
  const { data: memberships, error: membershipError } = await supabase
    .from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return { error: "An authorised research workspace is required.", status: 403 as const };
  if (memberships.length !== 1) return { error: "Select one active research workspace before continuing.", status: 409 as const };
  return { supabase, organisationId: (memberships[0] as unknown as { organisation_id: string }).organisation_id, userId: user.id };
}
export async function POST(request: Request) {
  const auth = await requireResearcher();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }
  const accession = typeof body === "object" && body !== null && "accession" in body
    ? String((body as { accession: unknown }).accession ?? "").trim().toUpperCase() : "";
  if (!accessionPattern.test(accession)) return NextResponse.json({ error: "Enter a valid UniProt accession, for example P04637." }, { status: 422 });
  try {
    const response = await fetch("https://alphafold.ebi.ac.uk/api/prediction/" + encodeURIComponent(accession), {
      headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20000)
    });
    if (response.status === 404) return NextResponse.json({ error: "No AlphaFold DB model was found for this accession. This does not mean a structure cannot be predicted by another engine." }, { status: 404 });
    if (!response.ok) return NextResponse.json({ error: "AlphaFold DB is temporarily unavailable.", upstreamStatus: response.status }, { status: 502 });
    const raw: unknown = await response.json();
    if (!Array.isArray(raw) || raw.length === 0) return NextResponse.json({ error: "AlphaFold DB returned no model records." }, { status: 404 });
    const models = raw.map((item: Record<string, unknown>) => ({
      accession: String(item.uniprotAccession ?? accession),
      entryId: String(item.entryId ?? ""),
      gene: item.gene,
      organism: item.organismScientificName,
      modelVersion: item.latestVersion,
      globalConfidenceMetric: item.globalMetricValue,
      confidenceMetricName: item.globalMetricName,
      pdbUrl: item.pdbUrl,
      cifUrl: item.cifUrl,
      paeDocUrl: item.paeDocUrl
    }));
    const jobTable = auth.supabase.from("scientific_engine_jobs" as never) as unknown as {
      insert: (values: Record<string, unknown>) => {
        select: (columns: string) => {
          single: () => Promise<{ data: { id: string } | null; error: unknown }>
        }
      }
    };
    const { data: job, error: insertError } = await jobTable.insert({
      organisation_id: auth.organisationId, engine_key: "alphafold_retrieval", status: "succeeded",
      input_snapshot: { accession }, input_sha256: null,
      parameters: { source: "AlphaFold Protein Structure Database API" },
      engine_version: String(models[0].modelVersion ?? "database-version-not-reported"),
      output_metadata: { models }, warnings: [],
      submitted_at: new Date().toISOString(), completed_at: new Date().toISOString(), created_by: auth.userId
    }).select("id").single();
    if (insertError || !job) return NextResponse.json({ error: "Model retrieved but provenance could not be saved to the research job ledger." }, { status: 500 });
    return NextResponse.json({ status: "retrieved", jobId: job.id, accession, models,
      interpretation: ["This is retrieval of a previously generated computational structure, not a new structure prediction.", "Confidence metrics are model estimates and do not establish experimental structural validity.", "Inspect model coverage, confidence and biological context before using this structure for docking or other downstream analyses."] });
  } catch {
    return NextResponse.json({ error: "Could not reach AlphaFold DB. Retry later or use an independently hosted structure-prediction engine." }, { status: 502 });
  }
}
