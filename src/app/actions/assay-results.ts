"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { generateGeneralizedObservations, deriveExperimentSeed, rankChEMBLBioactivityRecords, type GeneralizedSimulationConfig, type SimulationEvidence, type SimulationProvenance, type SimulationAssignment } from "@/lib/simulation-engine";

export type AssayObservationInput = {
  experimentId: string;
  programmeId?: string;
  compoundId?: string;
  targetId?: string;
  sampleId?: string;
  readout: string;
  value: number;
  unit: string;
  concentration?: number;
  concentrationUnit?: string;
  replicate: number;
  replicateType: "biological" | "technical";
  controlRole: "test_sample" | "positive_control" | "negative_control" | "vehicle_control" | "blank";
  conditions?: string;
  rawDataReference?: string;
  interpretation?: string;
  wellId?: string;
  importBatchId?: string;
  isSynthetic?: boolean;
};

async function context() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Authentication required." as const };
  const { data: membershipRows, error } = await supabase.from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  const memberships = (membershipRows ?? []) as unknown as { organisation_id: string }[];
  if (error || !memberships?.length) return { error: "No accessible research workspace." as const };
  if (memberships.length !== 1) return { error: "Select an active workspace before recording assay results." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}

export async function listAssayExperiments() {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error, records: [] };
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return { ok: false as const, message: "Workspace data access is not configured.", records: [] };
  const db = createSupabaseClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await db.from("experiments")
    .select("id,organisation_id,programme_id,name,compound_id,target_id,biological_system,sample_manifest,created_at,workspace_mode")
    .eq("organisation_id", ctx.organisationId).order("created_at", { ascending: false });
  if (error) return { ok: false as const, message: "Could not load experiments across this workspace.", records: [] };
  return { ok: true as const, records: (data ?? []) as unknown as Record<string, unknown>[] };
}

export async function listAssayObservations() {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error, records: [] };
  // Read both live and sandbox observations within the authenticated user's
  // organisation. Programme and parent/twin scoping is applied by each view.
  // This deliberately bypasses the active LIVE/SANDBOX RLS selector only
  // after verifying the caller's organisation membership above.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return { ok: false as const, message: "Workspace data access is not configured.", records: [] };
  const db = createSupabaseClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const records: Record<string, unknown>[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("assay_results").select("*")
      .eq("organisation_id", ctx.organisationId).order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) return { ok: false as const, message: "Could not load all assay observations. Retry or contact a workspace administrator.", records: [] };
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    records.push(...page);
    if (page.length < pageSize) break;
  }
  return { ok: true as const, records };
}

export async function createAssayObservation(input: AssayObservationInput) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!input.experimentId || !input.readout.trim() || !Number.isFinite(input.value) || !Number.isInteger(input.replicate) || input.replicate < 1) return { ok: false as const, message: "Provide a valid experiment, endpoint, numeric value and positive replicate number." };
  if (input.controlRole === "test_sample" && !input.compoundId && !input.sampleId?.trim()) return { ok: false as const, message: "A test sample needs a compound or sample ID." };
  const { data: experiment, error: experimentError } = await ctx.supabase.from("experiments").select("id,programme_id").eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  const experimentRecord = experiment as unknown as { id: string; programme_id: string | null } | null;
  if (experimentError || !experimentRecord) return { ok: false as const, message: "Experiment not found in this organisation." };
  if (input.compoundId) {
    const { data: compound } = await ctx.supabase.from("compounds").select("id,programme_id").eq("id", input.compoundId).eq("organisation_id", ctx.organisationId).maybeSingle();
    const compoundRecord = compound as unknown as { id: string; programme_id: string | null } | null;
    if (!compoundRecord) return { ok: false as const, message: "Compound is not available in this research organisation." };
    if (experimentRecord.programme_id && compoundRecord.programme_id && experimentRecord.programme_id !== compoundRecord.programme_id) return { ok: false as const, message: "The selected compound belongs to a different research programme." };
  }
  if (input.targetId) {
    const { data: target } = await ctx.supabase.from("targets").select("id,programme_id").eq("id", input.targetId).eq("organisation_id", ctx.organisationId).maybeSingle();
    const targetRecord = target as unknown as { id: string; programme_id: string | null } | null;
    if (!targetRecord) return { ok: false as const, message: "Target is not available in this research organisation." };
    if (experimentRecord.programme_id && targetRecord.programme_id && experimentRecord.programme_id !== targetRecord.programme_id) return { ok: false as const, message: "The selected target belongs to a different research programme." };
  }
  const row = {
    organisation_id: ctx.organisationId,
    experiment_id: input.experimentId,
    programme_id: experimentRecord.programme_id,
    compound_id: input.compoundId || null,
    target_id: input.targetId || null,
    sample_id: input.sampleId?.trim() || null,
    endpoint: input.readout.trim(),
    value_numeric: input.value,
    unit: input.unit,
    concentration_numeric: Number.isFinite(input.concentration) && (input.concentration ?? 0) > 0 ? input.concentration : null,
    concentration_unit: input.concentrationUnit?.trim() || null,
    replicate_label: String(input.replicate),
    replicate_number: input.replicate,
    replicate_type: input.replicateType,
    control_role: input.controlRole,
    assay_conditions: input.conditions?.trim() ? { text: input.conditions.trim() } : {},
    raw_data_reference: input.rawDataReference?.trim() || null,
    interpretation: input.interpretation?.trim() || null,
    quality_flag: "unreviewed",
    evidence_class: "observed",
    provenance_type: "measured_wet_lab",
    provenance_metadata: { source: "manual_entry", recordedAt: new Date().toISOString() }
  };
  const assayTable = ctx.supabase.from("assay_results") as unknown as { insert: (values: Record<string, unknown>) => { select: (columns: string) => { single: () => Promise<{ data: unknown; error: unknown }> } } };
  const { data, error } = await assayTable.insert(row).select("*").single();
  if (error) return { ok: false as const, message: "Could not save observation. Check linked records and workspace permissions." };
  revalidatePath("/assay-results");
  revalidatePath("/assay-qc");
  return { ok: true as const, record: data };
}

/** Supervisor-controlled reset for synthetic observations in an experiment and its linked in-silico twin. */
export async function clearSimulatedAssayObservations(experimentId: string) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error, count: 0, deletedIds: [] as string[] };
  if (!experimentId) return { ok: false as const, message: "Select an experiment before clearing observations.", count: 0, deletedIds: [] as string[] };

  const { data: membership, error: membershipError } = await (ctx.supabase as any)
    .from("organisation_memberships").select("role")
    .eq("organisation_id", ctx.organisationId).eq("user_id", ctx.user.id).maybeSingle();
  if (membershipError || !membership || !["owner", "admin", "principal_investigator"].includes(String(membership.role))) {
    return { ok: false as const, message: "Only an organisation owner, admin or principal investigator can clear simulated observations.", count: 0, deletedIds: [] as string[] };
  }

  const { data: selected, error: selectedError } = await (ctx.supabase as any)
    .from("experiments").select("id,programme_id,sample_manifest")
    .eq("id", experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (selectedError || !selected) return { ok: false as const, message: "The selected experiment is not available in this workspace.", count: 0, deletedIds: [] as string[] };

  const manifest = (selected.sample_manifest ?? {}) as Record<string, unknown>;
  const rootId = typeof manifest.simulationTwinOf === "string" ? manifest.simulationTwinOf : String(selected.id);
  const { data: workspaceExperiments, error: experimentsError } = await (ctx.supabase as any)
    .from("experiments").select("id,sample_manifest")
    .eq("organisation_id", ctx.organisationId).eq("programme_id", selected.programme_id);
  if (experimentsError) return { ok: false as const, message: "Could not resolve the linked sandbox twin. Nothing was deleted.", count: 0, deletedIds: [] as string[] };

  const relatedIds = (workspaceExperiments ?? []).filter((row: any) => {
    const twinManifest = (row.sample_manifest ?? {}) as Record<string, unknown>;
    return String(row.id) === rootId || twinManifest.simulationTwinOf === rootId;
  }).map((row: any) => String(row.id));
  if (!relatedIds.includes(String(selected.id))) relatedIds.push(String(selected.id));

  const { data: candidates, error: candidatesError } = await (ctx.supabase as any)
    .from("assay_results").select("id")
    .eq("organisation_id", ctx.organisationId).in("experiment_id", relatedIds)
    .eq("is_synthetic", true).like("provenance_type", "simulated_%");
  if (candidatesError) return { ok: false as const, message: "Could not identify simulated observations. Nothing was deleted.", count: 0, deletedIds: [] as string[] };
  const ids = (candidates ?? []).map((row: any) => String(row.id));
  if (!ids.length) return { ok: true as const, count: 0, deletedIds: [] as string[] };

  const { data: linked, error: linkError } = await (ctx.supabase as any)
    .from("research_project_record_links").select("assay_result_id")
    .eq("organisation_id", ctx.organisationId).in("assay_result_id", ids).limit(1);
  if (linkError || linked?.length) return { ok: false as const, message: "Some simulated observations are linked to research project records. Resolve those links before clearing; no observations were deleted.", count: 0, deletedIds: [] as string[] };

  const { data: reviewed, error: reviewError } = await (ctx.supabase as any)
    .from("assay_observation_reviews").select("observation_id")
    .eq("organisation_id", ctx.organisationId).in("observation_id", ids).limit(1);
  if (reviewError || reviewed?.length) return { ok: false as const, message: "Some simulated observations have review decisions attached. Resolve those review records before clearing; no observations were deleted.", count: 0, deletedIds: [] as string[] };

  const { data: deleted, error: deleteError } = await (ctx.supabase as any)
    .from("assay_results").delete().eq("organisation_id", ctx.organisationId)
    .in("experiment_id", relatedIds).in("id", ids).eq("is_synthetic", true)
    .like("provenance_type", "simulated_%").select("id");
  if (deleteError) return { ok: false as const, message: "Supabase could not clear the simulated observations. " + String(deleteError.message ?? ""), count: 0, deletedIds: [] as string[] };

  for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments", "/candidate-dossier"]) revalidatePath(route);
  const deletedIds = (deleted ?? []).map((row: any) => String(row.id));
  return { ok: true as const, count: deletedIds.length, deletedIds };
}

async function observationAdminContext() {
  const ctx = await context();
  if ("error" in ctx) return { error: ctx.error as string };
  const { data: membership, error } = await (ctx.supabase as any).from("organisation_memberships")
    .select("role").eq("organisation_id", ctx.organisationId).eq("user_id", ctx.user.id).maybeSingle() as { data: { role: string } | null; error: unknown };
  if (error || !membership || !["owner", "admin", "principal_investigator"].includes(String(membership.role))) {
    return { error: "Only an organisation owner, admin or principal investigator can delete assay observations." };
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { error: "Secure observation deletion is not configured. Contact the workspace administrator." };
  const db = createSupabaseClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return { ctx, db };
}

/** Delete one observation after verifying organisation ownership. Dependent review and project-link rows cascade with the observation. */
export async function deleteAssayObservation(id: string) {
  if (!id) return { ok: false as const, message: "Select an observation to delete." };
  const access = await observationAdminContext();
  if ("error" in access) return { ok: false as const, message: access.error };
  const { ctx, db } = access;
  const { data: candidate, error: candidateError } = await db.from("assay_results")
    .select("id").eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (candidateError || !candidate) return { ok: false as const, message: "Observation was not found in this organisation." };
  const { data, error } = await db.from("assay_results").delete()
    .eq("id", id).eq("organisation_id", ctx.organisationId).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Supabase could not delete this observation. " + String(error?.message ?? "No row was deleted.") };
  for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments", "/candidate-dossier"]) revalidatePath(route);
  return { ok: true as const, deletedId: String((data as {id:string}).id) };
}

/** Clear every observation belonging to the selected experiment. Dependent review and project-link rows cascade. */
export async function clearAllAssayObservations(experimentId: string) {
  if (!experimentId) return { ok: false as const, message: "Select an experiment before clearing observations.", count: 0, deletedIds: [] as string[] };
  const access = await observationAdminContext();
  if ("error" in access) return { ok: false as const, message: access.error, count: 0, deletedIds: [] as string[] };
  const { ctx, db } = access;
  const { data: experiment, error: experimentError } = await db.from("experiments")
    .select("id").eq("id", experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (experimentError || !experiment) return { ok: false as const, message: "The selected experiment was not found in this organisation.", count: 0, deletedIds: [] as string[] };
  const { data: candidates, error: candidatesError } = await db.from("assay_results")
    .select("id").eq("organisation_id", ctx.organisationId).eq("experiment_id", experimentId);
  if (candidatesError) return { ok: false as const, message: "Could not load the experiment observations. Nothing was deleted.", count: 0, deletedIds: [] as string[] };
  const ids = (candidates ?? []).map((row: {id:string}) => row.id);
  if (!ids.length) return { ok: true as const, count: 0, deletedIds: [] as string[] };
  const { data: deleted, error: deleteError } = await db.from("assay_results").delete()
    .eq("organisation_id", ctx.organisationId).eq("experiment_id", experimentId).in("id", ids).select("id");
  if (deleteError) return { ok: false as const, message: "Supabase could not clear the experiment observations. " + String(deleteError.message ?? ""), count: 0, deletedIds: [] as string[] };
  const deletedIds = (deleted ?? []).map((row: {id:string}) => row.id);
  for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments", "/candidate-dossier"]) revalidatePath(route);
  return { ok: true as const, count: deletedIds.length, deletedIds };
}


/**
 * Atomically persist a validated import batch. Rows may belong to multiple
 * experiments, but every referenced record must be inside this organisation.
 */
export async function createAssayObservationsBatch(inputs: AssayObservationInput[]) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!Array.isArray(inputs) || inputs.length === 0) return { ok: false as const, message: "Provide at least one observation." };
  if (inputs.some(x => !x.experimentId || !x.readout?.trim() || !x.unit?.trim() || !Number.isFinite(x.value) || !Number.isInteger(x.replicate) || x.replicate < 1 || !["biological", "technical"].includes(x.replicateType))) {
    return { ok: false as const, message: "Every row must contain a valid experiment, endpoint, numeric value, unit and positive replicate number." };
  }
  if (inputs.some(x => x.controlRole === "test_sample" && !x.compoundId && !x.sampleId?.trim())) {
    return { ok: false as const, message: "Every test sample needs a compound or sample ID." };
  }

  const experimentIds = [...new Set(inputs.map(x => x.experimentId))];
  const { data: experiments, error: experimentError } = await ctx.supabase.from("experiments")
    .select("id,programme_id,workspace_mode,assay_method_version_id").eq("organisation_id", ctx.organisationId).in("id", experimentIds);
  if (experimentError || (experiments ?? []).length !== experimentIds.length) {
    return { ok: false as const, message: "One or more experiments are unavailable in this organisation. No observations were saved." };
  }
  const experimentMap = new Map((experiments ?? []).map((x: {id:string;programme_id:string|null;workspace_mode?:string;assay_method_version_id?:string|null}) => [x.id, x]));
  const methodIds=[...new Set((experiments??[]).map((x:any)=>x.assay_method_version_id).filter(Boolean))] as string[];
  const methodMap=new Map<string,any>();
  if(methodIds.length){const {data,error}=await (ctx.supabase as any).from("assay_method_versions").select("id,endpoint_definitions").eq("organisation_id",ctx.organisationId).in("id",methodIds);if(error||(data??[]).length!==methodIds.length)return {ok:false as const,message:"An experiment assay method version is unavailable. No observations were saved."};for(const m of data??[])methodMap.set(m.id,m);}
  const compoundIds = [...new Set(inputs.map(x => x.compoundId).filter((x): x is string => Boolean(x)))];
  const targetIds = [...new Set(inputs.map(x => x.targetId).filter((x): x is string => Boolean(x)))];
  const compoundMap = new Map<string, {programme_id:string|null}>();
  const targetMap = new Map<string, {programme_id:string|null}>();
  if (compoundIds.length) {
    const { data, error } = await ctx.supabase.from("compounds").select("id,programme_id")
      .eq("organisation_id", ctx.organisationId).in("id", compoundIds) as unknown as { data: { id: string; programme_id: string | null }[] | null; error: unknown };
    if (error || (data ?? []).length !== compoundIds.length) return { ok: false as const, message: "A compound is unavailable in this organisation. No observations were saved." };
    for (const row of data ?? []) compoundMap.set(row.id, row);
  }
  if (targetIds.length) {
    const { data, error } = await ctx.supabase.from("targets").select("id,programme_id")
      .eq("organisation_id", ctx.organisationId).in("id", targetIds) as unknown as { data: { id: string; programme_id: string | null }[] | null; error: unknown };
    if (error || (data ?? []).length !== targetIds.length) return { ok: false as const, message: "A target is unavailable in this organisation. No observations were saved." };
    for (const row of data ?? []) targetMap.set(row.id, row);
  }

  for (const input of inputs) {
    const experiment = experimentMap.get(input.experimentId)!;
    if(input.isSynthetic && experiment.workspace_mode!=="sandbox") return {ok:false as const,message:"Synthetic/demo observations can only be saved in the sandbox. No observations were saved."};
    if(experiment.assay_method_version_id){const method=methodMap.get(experiment.assay_method_version_id);const endpoints=Array.isArray(method?.endpoint_definitions)?method.endpoint_definitions:[];const match=endpoints.find((item:any)=>String(item.key??"").toLowerCase()===input.readout.trim().toLowerCase()||String(item.label??"").toLowerCase()===input.readout.trim().toLowerCase());if(!match)return {ok:false as const,message:"Endpoint is not defined by the assay method linked to this experiment. No observations were saved."};}
    const compound = input.compoundId ? compoundMap.get(input.compoundId) : null;
    const target = input.targetId ? targetMap.get(input.targetId) : null;
    if (experiment.programme_id && compound?.programme_id && experiment.programme_id !== compound.programme_id) return { ok: false as const, message: "A compound belongs to a different programme. No observations were saved." };
    if (experiment.programme_id && target?.programme_id && experiment.programme_id !== target.programme_id) return { ok: false as const, message: "A target belongs to a different programme. No observations were saved." };
  }
  const rows = inputs.map(input => {
    const experiment = experimentMap.get(input.experimentId)!;
    return {
      organisation_id: ctx.organisationId, experiment_id: input.experimentId, programme_id: experiment.programme_id,
      compound_id: input.compoundId || null, target_id: input.targetId || null, sample_id: input.sampleId?.trim() || null,
      endpoint: input.readout.trim(), value_numeric: input.value, unit: input.unit,
      concentration_numeric: Number.isFinite(input.concentration) && (input.concentration ?? 0) > 0 ? input.concentration : null,
      concentration_unit: input.concentrationUnit?.trim() || null, replicate_label: String(input.replicate),
      replicate_number: input.replicate, replicate_type: input.replicateType, control_role: input.controlRole,
      assay_conditions: input.conditions?.trim() ? { text: input.conditions.trim() } : {},
      raw_data_reference: input.rawDataReference?.trim() || null,
      well_id: input.wellId?.trim() || null,
      import_batch_id: input.importBatchId || null,
      is_synthetic: !!input.isSynthetic, interpretation: input.interpretation?.trim() || null,
      quality_flag: "unreviewed", evidence_class: "observed", provenance_type: "measured_wet_lab", provenance_metadata: { source: input.isSynthetic ? "sandbox_demo_import" : "measured_import" }
    };
  });
  const assayTable = ctx.supabase.from("assay_results") as unknown as { insert: (values: Record<string, unknown>[]) => { select: (columns: string) => Promise<{data: unknown[] | null; error: unknown}> } };
  const { data, error } = await assayTable.insert(rows).select("*");
  if (error) return { ok: false as const, message: "The observation batch could not be saved. No partial import was reported as successful." };
  for (const path of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments"]) revalidatePath(path);
  return { ok: true as const, records: data ?? [], count: rows.length };
}


export async function setAssayObservationExclusion(input: { id: string; excluded: boolean; reason?: string }) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!input.id || (input.excluded && !input.reason?.trim())) {
    return { ok: false as const, message: "Provide an observation ID and a documented reason when excluding a row." };
  }
  const { data, error } = await (ctx.supabase as any).from("assay_results")
    .update({ is_excluded: input.excluded, exclusion_reason: input.excluded ? input.reason!.trim() : null })
    .eq("id", input.id).eq("organisation_id", ctx.organisationId)
    .select("id,is_excluded,exclusion_reason").maybeSingle();
  if (error || !data) return { ok: false as const, message: "The observation exclusion mask could not be saved. The raw value was not changed." };
  for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response"]) revalidatePath(route);
  return { ok: true as const, record: data };
}



export async function generateComputationalAssayObservations(input: {
  experimentId: string;
  config: GeneralizedSimulationConfig;
  evidence: SimulationEvidence[];
  provenanceType: SimulationProvenance;
  fallbackConcentrations?: number[];
  fallbackReplicates?: number;
}) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };

  // This operation intentionally crosses from a live source experiment into its
  // sandbox twin. The normal client is correctly restricted to one workspace at
  // a time, so use a server-only service client after re-checking the caller's
  // organisation role. Never expose this client or its key to the browser.
  const membershipClient = ctx.supabase as any;
  const { data: membership, error: membershipError } = await membershipClient
    .from("organisation_memberships").select("role")
    .eq("organisation_id", ctx.organisationId).eq("user_id", ctx.user.id).maybeSingle();
  const allowedRoles = ["owner", "admin", "principal_investigator", "researcher"];
  if (membershipError || !membership || !allowedRoles.includes(String(membership.role))) {
    return { ok: false as const, message: "Your workspace role does not permit computational assay simulations." };
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return { ok: false as const, message: "Sandbox simulation persistence is not configured on the server. Ask an administrator to configure the Supabase service role." };
  }
  const db = createSupabaseClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  }) as any;
  const { data: source, error } = await db.from("experiments")
    .select("id,organisation_id,programme_id,name,experiment_type,protocol_name,protocol_version,protocol_reference,biological_system,controls,conditions,replicate_design,status,created_by,compound_id,target_id,sample_manifest,assay_method_version_id,workspace_mode")
    .eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (error || !source) return { ok: false as const, message: "Experiment not found in this organisation." };

  const endpoint = input.config.endpoint.trim();
  const defaultCvPercent = source.experiment_type === "biochemical_assay" ? 3
    : source.experiment_type === "cell_based_assay" ? 6 : 5;
  const simulationConfig: GeneralizedSimulationConfig = {
    ...input.config,
    seed: deriveExperimentSeed(String(source.id)),
    cvPercent: Number.isFinite(input.config.cvPercent) ? input.config.cvPercent : defaultCvPercent,
  };
  const responseUnit = input.config.responseUnit.trim();


  if (!endpoint || !responseUnit) return { ok: false as const, message: "Endpoint and response unit are required." };
  if (source.assay_method_version_id) {
    const { data: method, error: methodError } = await db.from("assay_method_versions")
      .select("endpoint_definitions").eq("id", source.assay_method_version_id)
      .eq("organisation_id", ctx.organisationId).maybeSingle();
    if (methodError || !method) return { ok: false as const, message: "The linked assay method version could not be loaded." };
    const definitions = Array.isArray(method.endpoint_definitions) ? method.endpoint_definitions as Array<{key?:string;label?:string}> : [];
    if (!definitions.some(item => String(item.key ?? "").toLowerCase() === endpoint.toLowerCase()
      || String(item.label ?? "").toLowerCase() === endpoint.toLowerCase())) {
      return { ok: false as const, message: "The selected endpoint is not registered in the experiment assay method." };
    }
  }

  const sourceManifest = source.sample_manifest && typeof source.sample_manifest === "object" && !Array.isArray(source.sample_manifest)
    ? source.sample_manifest as Record<string, unknown> : {};
  const sourceWells = Array.isArray((sourceManifest as any).wells) ? (sourceManifest as any).wells as Array<Record<string, unknown>> : [];
  let simulationExperiment = source;
  let simulationManifest = sourceManifest;
  let plateLayout: any = null;
  let plateWells: any[] = [];
  let plateCapacity = 96;

  if (source.workspace_mode !== "sandbox") {
    const { data: existingTwin } = await db.from("experiments")
      .select("id,organisation_id,programme_id,name,compound_id,target_id,sample_manifest,assay_method_version_id,workspace_mode")
      .eq("organisation_id", source.organisation_id).eq("programme_id", source.programme_id).eq("workspace_mode", "sandbox")
      .contains("sample_manifest", { simulationTwinOf: source.id })
      .order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (existingTwin) {
      simulationExperiment = existingTwin;
      simulationManifest = existingTwin.sample_manifest ?? {};
    } else {
      const twinManifest = {
        ...sourceManifest,
        simulationTwin: true,
        simulationTwinOf: source.id,
        simulationTwinSourceName: source.name,
        wells: sourceWells,
      };
      const { data: createdTwin, error: twinError } = await db.from("experiments").insert({
        organisation_id: source.organisation_id,
        programme_id: source.programme_id,
        target_id: source.target_id,
        compound_id: source.compound_id,
        name: source.name + " [In Silico Simulation]",
        experiment_type: source.experiment_type,
        protocol_name: source.protocol_name,
        protocol_version: source.protocol_version,
        protocol_reference: source.protocol_reference,
        biological_system: source.biological_system,
        controls: source.controls ?? {},
        conditions: source.conditions ?? {},
        replicate_design: source.replicate_design ?? {},
        status: "planned",
        created_by: ctx.user.id,
        sample_manifest: twinManifest,
        quality_control: {},
        instrument_metadata: { simulationTwin: true, sourceExperimentId: source.id },
        reviewer_status: "not_reviewed",
        workspace_mode: "sandbox",
        assay_method_version_id: source.assay_method_version_id,
      }).select("id,organisation_id,programme_id,name,compound_id,target_id,sample_manifest,assay_method_version_id,workspace_mode").single();

      if (twinError || !createdTwin) {
        // A second click/request may have created the twin after our initial
        // lookup. The database unique index arbitrates that race; reuse its
        // winner rather than creating a second experiment.
        const isTwinConflict = String(twinError?.code ?? "") === "23505";
        if (isTwinConflict) {
          const { data: concurrentTwin, error: lookupError } = await db.from("experiments")
            .select("id,organisation_id,programme_id,name,compound_id,target_id,sample_manifest,assay_method_version_id,workspace_mode")
            .eq("organisation_id", source.organisation_id).eq("programme_id", source.programme_id).eq("workspace_mode", "sandbox")
            .contains("sample_manifest", { simulationTwin: true, simulationTwinOf: source.id })
            .order("created_at", { ascending: true }).limit(1).maybeSingle();
          if (!lookupError && concurrentTwin) {
            simulationExperiment = concurrentTwin;
            simulationManifest = concurrentTwin.sample_manifest ?? {};
          } else {
            return { ok: false as const, message: "A sandbox twin was created by another request, but could not be reloaded. Retry the simulation; no live data was modified." };
          }
        } else {
          return { ok: false as const, message: "Could not create the linked sandbox twin. The live experiment was not modified. " + String(twinError?.message ?? "") };
        }
      } else {
        simulationExperiment = createdTwin;
        simulationManifest = twinManifest;
      }
    }

    const { data: sourceLayout } = await db.from("plate_layouts")
      .select("id,programme_id,plate_format,layout_version,defaults,range_rows")
      .eq("organisation_id", ctx.organisationId).eq("experiment_id", source.id)
      .eq("workspace_mode", "live").order("layout_version", { ascending: false }).limit(1).maybeSingle();
    if (sourceLayout) {
      plateCapacity = Number(sourceLayout.plate_format) || 96;
      const { data: existingLayout } = await db.from("plate_layouts").select("id")
        .eq("organisation_id", ctx.organisationId).eq("experiment_id", simulationExperiment.id)
        .eq("workspace_mode", "sandbox").order("layout_version", { ascending: false }).limit(1).maybeSingle();
      if (existingLayout) {
        plateLayout = existingLayout;
      } else {
        const { data: clonedLayout, error: layoutError } = await db.from("plate_layouts").insert({
          organisation_id: ctx.organisationId, experiment_id: simulationExperiment.id,
          programme_id: source.programme_id, plate_format: sourceLayout.plate_format,
          layout_version: sourceLayout.layout_version, defaults: sourceLayout.defaults ?? {},
          range_rows: sourceLayout.range_rows ?? [], workspace_mode: "sandbox", created_by: ctx.user.id,
        }).select("id").single();
        if (layoutError || !clonedLayout) return { ok: false as const, message: "Sandbox twin was created, but its plate layout could not be cloned. No simulated observations were saved." };
        plateLayout = clonedLayout;
      }
      const { data: sourceAssignments, error: wellsError } = await db.from("plate_wells")
        .select("well_coordinate,sample_id,label,role,concentration_numeric,concentration_unit,replicate_number,compound_id,target_id,metadata")
        .eq("organisation_id", ctx.organisationId).eq("plate_layout_id", sourceLayout.id).order("well_coordinate");
      if (wellsError) return { ok: false as const, message: "Could not read the source plate assignments. No simulated observations were saved." };
      if (plateLayout && !(await db.from("plate_wells").select("id").eq("organisation_id", ctx.organisationId).eq("plate_layout_id", plateLayout.id).limit(1)).data?.length) {
        const clonedWells = (sourceAssignments ?? []).map((w: any) => ({
          organisation_id: ctx.organisationId, plate_layout_id: plateLayout.id,
          well_coordinate: w.well_coordinate, sample_id: w.sample_id, label: w.label,
          role: w.role, concentration_numeric: w.concentration_numeric,
          concentration_unit: w.concentration_unit, replicate_number: w.replicate_number,
          compound_id: w.compound_id || source.compound_id, target_id: w.target_id || source.target_id,
          metadata: w.metadata ?? {}, workspace_mode: "sandbox",
        }));
        if (clonedWells.length) {
          const { error: cloneWellsError } = await db.from("plate_wells").insert(clonedWells);
          if (cloneWellsError) return { ok: false as const, message: "Could not clone the plate wells into the sandbox twin. No simulated observations were saved." };
        }
      }
      plateWells = sourceAssignments ?? [];
    }
  } else {
    const { data: ownLayout } = await db.from("plate_layouts").select("id,plate_format")
      .eq("organisation_id", ctx.organisationId).eq("experiment_id", source.id)
      .eq("workspace_mode", "sandbox").order("layout_version", { ascending: false }).limit(1).maybeSingle();
    if (ownLayout) {
      plateCapacity = Number(ownLayout.plate_format) || 96;
      const { data } = await db.from("plate_wells").select("*")
        .eq("organisation_id", ctx.organisationId).eq("plate_layout_id", ownLayout.id).order("well_coordinate");
      plateWells = data ?? [];
    }
  }

  const assignmentsFromPersistent = plateWells.map((w: any) => ({
    wellCoordinate: String(w.well_coordinate),
    sampleId: String(w.sample_id || w.label || w.well_coordinate),
    concentration: Number(w.concentration_numeric),
    concentrationUnit: String(w.concentration_unit || input.config.concentrationUnit),
    replicate: Number(w.replicate_number || 1),
    compoundId: String(w.compound_id || simulationExperiment.compound_id || "") || null,
    targetId: String(w.target_id || simulationExperiment.target_id || "") || null,
    role: String(w.role || "test_sample"),
  })).filter((w: any) => w.role === "test_sample");

  let assignments: SimulationAssignment[] = assignmentsFromPersistent.length
    ? assignmentsFromPersistent.map(({ role: _role, ...w }: any) => w)
    : sourceWells.filter(w => String(w.role || "test_sample") === "test_sample").map(w => ({
        wellCoordinate: String(w.well || w.wellCoordinate || ""),
        sampleId: String(w.sampleId || w.label || w.well || ""),
        concentration: Number(w.concentration),
        concentrationUnit: String(w.unit || simulationConfig.concentrationUnit),
        replicate: Number(w.replicate || 1),
        compoundId: simulationExperiment.compound_id || null,
        targetId: simulationExperiment.target_id || null,
      }));

  if (!plateWells.length) {
    return { ok: false as const, message: "No saved plate wells were found for this experiment. Assign wells in the plate layout before running a simulation; generated observations must map to recorded wells." };
  }
  if (plateWells.length > plateCapacity || assignments.length > plateCapacity) {
    return { ok: false as const, message: `The saved plate layout exceeds its ${plateCapacity}-well capacity. Reduce the assigned wells in the plate designer before running; no observations were saved.` };
  }
  const uniqueCoordinates = new Set(plateWells.map((w: any) => String(w.well_coordinate).trim().toUpperCase()));
  if (uniqueCoordinates.size !== plateWells.length) {
    return { ok: false as const, message: "The saved plate layout contains duplicate well coordinates. Correct the plate assignments before running; no observations were saved." };
  }
  if (!assignments.length) {
    return { ok: false as const, message: "No test-sample wells are assigned. Assign at least one test-sample well in the plate layout; control wells are not simulated as test observations." };
  }

  // Check legacy manifests at experiment granularity (each well repeats the same seed),
  // then atomically reserve the selected seed to prevent concurrent experiments colliding.
  const { data: priorSeedRows, error: priorSeedError } = await db.from("assay_results")
    .select("experiment_id,simulation_manifest,provenance_metadata")
    .eq("organisation_id", ctx.organisationId)
    .eq("programme_id", simulationExperiment.programme_id)
    .eq("is_synthetic", true).limit(10000);
  if (priorSeedError) return { ok: false as const, message: "Could not verify programme-wide potency/seed uniqueness. No observations were saved." };
  const requestedPotency = Number(simulationConfig.potency);
  const legacyCollision = (seed: number) => (priorSeedRows ?? []).some((row: any) => {
    if (row.experiment_id === simulationExperiment.id) return false;
    const manifest = row.simulation_manifest ?? row.provenance_metadata?.simulationManifest ?? {};
    return Number(manifest.potency) === requestedPotency && Number(manifest.seed) === seed;
  });
  let reservation: any = null;
  let reservationCreated = false;
  const { data: existingReservation, error: existingReservationError } = await db.from("simulation_seed_reservations")
    .select("id,seed").eq("organisation_id", ctx.organisationId)
    .eq("programme_id", simulationExperiment.programme_id)
    .eq("experiment_id", simulationExperiment.id).eq("potency", requestedPotency)
    .order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (existingReservationError) return { ok: false as const, message: "Could not inspect the experiment seed reservation. No observations were saved." };
  if (existingReservation) {
    reservation = existingReservation;
    simulationConfig.seed = Number(existingReservation.seed);
  } else {
    while (legacyCollision(simulationConfig.seed)) simulationConfig.seed += 1;
  }
  for (let attempt = 0; !reservation && attempt < 100; attempt += 1) {
    const { data, error: reservationError } = await db.from("simulation_seed_reservations")
      .insert({ organisation_id: ctx.organisationId, programme_id: simulationExperiment.programme_id,
        experiment_id: simulationExperiment.id, potency: requestedPotency, seed: simulationConfig.seed })
      .select("id,seed").single();
    if (!reservationError && data) { reservation = data; reservationCreated = true; break; }
    if (String(reservationError?.code ?? "") === "23505") {
      const { data: racedReservation } = await db.from("simulation_seed_reservations")
        .select("id,seed").eq("organisation_id", ctx.organisationId)
        .eq("programme_id", simulationExperiment.programme_id)
        .eq("experiment_id", simulationExperiment.id).eq("potency", requestedPotency)
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (racedReservation) { reservation = racedReservation; simulationConfig.seed = Number(racedReservation.seed); break; }
      simulationConfig.seed += 1;
      continue;
    }
    return { ok: false as const, message: "Could not reserve a unique simulation seed. No observations were saved. " + String(reservationError?.message ?? "") };
  }
  if (!reservation) return { ok: false as const, message: "Could not allocate a unique simulation seed after 100 attempts. No observations were saved." };


  let simulated;
  try {
    simulated = generateGeneralizedObservations(assignments, simulationConfig, input.provenanceType, input.evidence);
  } catch (cause) {
    if (reservationCreated && reservation?.id) await db.from("simulation_seed_reservations").delete()
      .eq("id", reservation.id).eq("organisation_id", ctx.organisationId);
    return { ok: false as const, message: cause instanceof Error ? cause.message : "Simulation parameters are invalid." };
  }

  const evidenceTierLabel = ({
    simulated_tier1_literature: "Tier 1 Literature",
    simulated_tier2_qsar: "Tier 2 QSAR",
    simulated_tier3_variant: "Tier 3 Variant",
    simulated_tier4_parametric: "Tier 4 Parametric",
  } as Record<string, string>)[input.provenanceType] ?? input.provenanceType;
  const modelLabel = input.config.model === "4pl_hill" ? "4PL Hill"
    : input.config.model === "michaelis_menten_ki" ? "Cheng-Prusoff Ki"
    : "One-site binding";
  const formatParameter = (value: number) => Number.isFinite(value) ? String(Number(value.toPrecision(6))) : "n/a";
  const conditionsSummary = [
    "Simulated",
    evidenceTierLabel,
    "Model: " + modelLabel,
    simulationConfig.potencyKind + "=" + formatParameter(simulationConfig.potency) + " " + simulationConfig.concentrationUnit,
    "Hill=" + formatParameter(simulationConfig.hillSlope),
    "CV=" + formatParameter(simulationConfig.cvPercent) + "%",
    "Seed=" + String(simulationConfig.seed),
  ].join(" · ");

  // A repeated promotion or a retry after a downstream persistence failure must
  // reuse the already-saved observations for this exact sandbox twin/potency/seed.
  // The reservation is unique per experiment and potency; this read makes the
  // subsequent write idempotent rather than appending a second simulated plate.
  const { data: existingObservations, error: existingObservationError } = await db.from("assay_results")
    .select("*").eq("organisation_id", ctx.organisationId)
    .eq("experiment_id", simulationExperiment.id).eq("is_synthetic", true)
    .contains("simulation_manifest", { potency: requestedPotency, seed: simulationConfig.seed })
    .order("well_coordinate", { ascending: true });
  if (existingObservationError) {
    if (reservationCreated && reservation?.id) await db.from("simulation_seed_reservations").delete()
      .eq("id", reservation.id).eq("organisation_id", ctx.organisationId);
    return { ok: false as const, message: "Could not check for an existing simulation run. No observations were added." };
  }
  if (existingObservations?.length) {
    for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments", "/plate-layout"]) revalidatePath(route);
    return { ok: true as const, count: existingObservations.length, records: existingObservations,
      experimentId: simulationExperiment.id, experimentName: simulationExperiment.name,
      sourceExperimentId: source.id, provenanceType: input.provenanceType, reused: true as const };
  }

  const rows = simulated.map(w => ({
    organisation_id: ctx.organisationId,
    experiment_id: simulationExperiment.id,
    programme_id: simulationExperiment.programme_id,
    compound_id: w.compoundId || simulationExperiment.compound_id || null,
    target_id: w.targetId || simulationExperiment.target_id || null,
    sample_id: w.sampleId,
    endpoint,
    endpoint_key: endpoint,
    assay_method_version_id: simulationExperiment.assay_method_version_id,
    value_numeric: w.value,
    unit: responseUnit,
    concentration_numeric: w.concentration,
    concentration_unit: w.concentrationUnit,
    replicate_label: String(w.replicate),
    replicate_number: w.replicate,
    replicate_type: "technical",
    control_role: "test_sample",
    assay_conditions: { text: conditionsSummary, computational: true, simulationTwinOf: source.id },
    raw_data_reference: "Computational model; see simulation_manifest",
    interpretation: "Simulated response only. Not a wet-lab measurement.",
    quality_flag: "unreviewed",
    evidence_class: "derived",
    provenance_type: input.provenanceType,
    provenance_metadata: { simulationManifest: { ...w.simulationManifest, seed: simulationConfig.seed, potency: simulationConfig.potency, potencyKind: simulationConfig.potencyKind, seedReservationId: reservation.id }, actorUserId: ctx.user.id, simulationTwinOf: source.id },
    simulation_manifest: { ...w.simulationManifest, seed: simulationConfig.seed, potency: simulationConfig.potency, potencyKind: simulationConfig.potencyKind, seedReservationId: reservation.id },
    well_coordinate: w.wellCoordinate,
    is_excluded: false,
    is_synthetic: true,
    well_id: w.wellCoordinate,
  }));

  const assayTable = db.from("assay_results");
  const { data: saved, error: saveError } = await assayTable.insert(rows).select("*");
  if (saveError) {
    if (reservationCreated) await db.from("simulation_seed_reservations").delete().eq("id", reservation.id)
      .eq("organisation_id", ctx.organisationId);
    return { ok: false as const, message: "Virtual observations could not be saved to the sandbox twin. " + String(saveError.message ?? "Check the sandbox layout and permissions.") };
  }
  for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments", "/plate-layout"]) revalidatePath(route);
  return { ok: true as const, count: rows.length, records: saved ?? [], experimentId: simulationExperiment.id, experimentName: simulationExperiment.name, sourceExperimentId: source.id, provenanceType: input.provenanceType };
}


/** Retrieve and rank ChEMBL potency records for the configured molecule/target/system. */
export async function searchChEMBLAssayBenchmarks(input: {
  experimentId: string;
  moleculeChemblId?: string;
  targetChemblId?: string;
  targetOrganism?: string;
}) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error, records: [] };
  if (!input.experimentId || !(input.moleculeChemblId || input.targetChemblId || input.targetOrganism)) {
    return { ok: false as const, message: "Provide an experiment and at least one ChEMBL molecule, target or organism identifier.", records: [] };
  }
  const { data: experiment, error } = await (ctx.supabase as any).from("experiments")
    .select("id,organisation_id,programme_id,experiment_type")
    .eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (error || !experiment) return { ok: false as const, message: "Experiment not found in this organisation.", records: [] };
  const params = new URLSearchParams({ limit: "100", offset: "0" });
  if (input.moleculeChemblId) params.set("molecule_chembl_id", input.moleculeChemblId.trim());
  if (input.targetChemblId) params.set("target_chembl_id", input.targetChemblId.trim());
  if (input.targetOrganism) params.set("target_organism", input.targetOrganism.trim());
  const url = "https://www.ebi.ac.uk/chembl/api/data/activity.json?" + params.toString();
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) return { ok: false as const, message: "ChEMBL returned HTTP " + response.status + ".", records: [] };
    const payload = await response.json() as { activities?: Array<Record<string, unknown>> };
    const rawActivities = (payload.activities ?? []) as Array<Record<string, unknown>>;
    const targetIds = [...new Set(rawActivities.map(row => String(row.target_chembl_id ?? "")).filter(Boolean))];
    const targetTypes = new Map<string, string>();
    await Promise.all(targetIds.map(async targetId => {
      try {
        const targetResponse = await fetch("https://www.ebi.ac.uk/chembl/api/data/target/" + encodeURIComponent(targetId) + ".json", {
          headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000),
        });
        if (targetResponse.ok) {
          const targetPayload = await targetResponse.json() as { target_type?: string };
          if (targetPayload.target_type) targetTypes.set(targetId, targetPayload.target_type);
        }
      } catch { /* retain the activity as general when target metadata is unavailable */ }
    }));
    const activities = rawActivities.map(row => ({
      ...row, target_type: row.target_type ?? targetTypes.get(String(row.target_chembl_id ?? "")) ?? null,
    }));
    const ranked = rankChEMBLBioactivityRecords(
      activities as any[],
      String(experiment.experiment_type ?? ""),
    );
    return { ok: true as const, assayClass: experiment.experiment_type === "biochemical_assay" ? "Biochemical Target Assay" : experiment.experiment_type === "cell_based_assay" ? "Functional Cell/Organism Assay" : "General Bioactivity Assay",
      defaultCvPercent: experiment.experiment_type === "biochemical_assay" ? 3 : experiment.experiment_type === "cell_based_assay" ? 6 : 5,
      records: ranked.slice(0, 50) };
  } catch {
    return { ok: false as const, message: "ChEMBL could not be reached. No benchmark records were changed or persisted.", records: [] };
  }
}
