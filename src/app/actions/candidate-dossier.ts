"use server";

import { createClient } from "@/lib/supabase/server";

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

  const tables = [
    ["programmes", "programmes"], ["programmeTracks", "programme_research_tracks"], ["compounds", "compounds"], ["targets", "targets"],
    ["evidence", "evidence_sources"], ["experiments", "experiments"],
    ["observations", "assay_results"], ["doseResponseCurves", "dose_response_curves"], ["protocols", "research_protocol_records"], ["screening", "screening_jobs"],
    ["assessments", "candidate_assessments"], ["relationships", "evidence_relationships"],
    ["engineJobs", "scientific_engine_jobs"], ["scientificCandidates", "scientific_candidates"],
    ["immunoinformaticsAnalyses", "immunoinformatics_analyses"], ["vaccineResearchRecords", "vaccine_research_records"], ["diagnosticResearchRecords", "diagnostic_research_records"],
    ["artifacts", "research_artifacts"], ["artifactLinks", "research_artifact_links"],
    ["literatureSources", "literature_sources"], ["literatureSourceLinks", "literature_source_links"], ["biologicalTargets", "biological_targets"], ["scientificEvidenceLinks", "scientific_evidence_links"]
  ] as const;

  const results = await Promise.all(tables.map(async ([key, table]) => {
    const { data, error } = await db.from(table).select("*")
      .eq("organisation_id", organisationId).order("created_at", { ascending: false }).limit(1000);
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
