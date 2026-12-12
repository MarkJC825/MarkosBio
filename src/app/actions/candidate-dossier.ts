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


export async function getRatifiedCandidateDossierSnapshot(candidateId:string) {
  const supabase=await createClient();
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user)return {ok:false as const,message:"Sign in to retrieve a ratified candidate dossier."};
  if(!/^[0-9a-f-]{36}$/i.test(candidateId))return {ok:false as const,message:"A valid scientific candidate ID is required."};
  const {data:members,error:membershipError}=await (supabase as any).from("organisation_memberships")
    .select("organisation_id").eq("user_id",user.id);
  if(membershipError||!members?.length||members.length!==1)return {ok:false as const,message:"Select one active research workspace."};
  const organisationId=members[0].organisation_id;
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)return {ok:false as const,message:"Secure dossier retrieval is not configured."};
  const admin=createAdminClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:candidate,error:candidateError}=await admin.from("scientific_candidates")
    .select("id,organisation_id,programme_id,label,source_compound_id")
    .eq("id",candidateId).eq("organisation_id",organisationId).maybeSingle();
  if(candidateError||!candidate)return {ok:false as const,message:"Candidate not found in this workspace."};
  const {data:artifacts,error:artifactError}=await admin.from("research_artifacts")
    .select("id,source_candidate_id,checksum_sha256,metadata,created_at,label")
    .eq("organisation_id",organisationId).eq("programme_id",candidate.programme_id)
    .eq("source_candidate_id",candidateId).eq("research_category","ratified_dossier")
    .order("created_at",{ascending:false}).limit(20);
  if(artifactError)return {ok:false as const,message:"Could not retrieve ratified dossier snapshots."};
  const matching=(artifacts??[]).find((artifact:any)=>artifact.metadata?.candidate_id===candidateId);
  if(!matching)return {ok:false as const,message:"No ratified immutable dossier snapshot exists for this candidate yet."};
  const {data:valid,error:verifyError}=await admin.rpc("verify_ratified_candidate_dossier_snapshot",{p_artifact_id:matching.id});
  if(verifyError||valid!==true)return {ok:false as const,message:"The ratified dossier checksum could not be verified. Export is blocked."};
  return {ok:true as const,candidate,artifact:matching,snapshot:matching.metadata,checksum:matching.checksum_sha256};
}
