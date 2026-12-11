"use server";

import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";

export async function getCandidateDossierData() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false as const, message: "Sign in to assemble a candidate dossier." };

  const db = supabase as any;
  const { data: memberships, error: membershipError } = await db
    .from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return { ok: false as const, message: "No accessible research workspace." };
  if (memberships.length !== 1) return { ok: false as const, message: "Select one active research workspace before assembling a dossier." };
  const organisationId = (memberships[0] as { organisation_id: string }).organisation_id;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return { ok: false as const, message: "Secure dossier retrieval is not configured on the server." };
  // Auth is established and organisation membership verified above. Use a scoped
  // privileged reader so sandbox twin experiments, observations and curves are not
  // silently removed by the workspace-mode RLS policy.
  const scopedDb = createAdminClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

  const tables = [
    ["programmes", "programmes"], ["programmeTracks", "programme_research_tracks"], ["compounds", "compounds"], ["targets", "targets"],
    ["evidence", "evidence_sources"], ["experiments", "experiments"],
    ["observations", "assay_results"], ["doseResponseCurves", "dose_response_curves"], ["protocols", "research_protocol_records"], ["screening", "screening_jobs"],
    ["assessments", "candidate_assessments"], ["relationships", "evidence_relationships"],
    ["batchScreeningRuns", "batch_screening_runs"], ["batchScreeningResults", "batch_screening_results"],
    ["engineJobs", "scientific_engine_jobs"], ["scientificCandidates", "scientific_candidates"],
    ["immunoinformaticsAnalyses", "immunoinformatics_analyses"], ["vaccineResearchRecords", "vaccine_research_records"], ["diagnosticResearchRecords", "diagnostic_research_records"],
    ["artifacts", "research_artifacts"], ["artifactLinks", "research_artifact_links"],
    ["literatureSources", "literature_sources"], ["literatureSourceLinks", "literature_source_links"], ["biologicalTargets", "biological_targets"], ["scientificEvidenceLinks", "scientific_evidence_links"], ["stageGateDecisions", "stage_gate_decisions"]
  ] as const;

  const results = await Promise.all(tables.map(async ([key, table]) => {
    const { data, error } = await scopedDb.from(table).select("*")
      .eq("organisation_id", organisationId).limit(2000);
    return { key, data: data ?? [], error };
  }));
  const failed = results.find(result => result.error);
  if (failed) return { ok: false as const, message: "Could not load all persisted records required for the candidate dossier." };

  return {
    ok: true as const,
    ...Object.fromEntries(results.map(result => [result.key, result.data])),
    scope: "Organisation-scoped persisted records. Programme-level context is not automatically attributable to an individual compound."
  };
}
