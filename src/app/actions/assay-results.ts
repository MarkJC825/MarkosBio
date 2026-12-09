"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { generateVirtualWells, type BioactivityEvidence, type SimulationConfig, type ProvenanceType } from "@/lib/computational-assay";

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
  sourceAttestation?: boolean;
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
  const { data, error } = await ctx.supabase.from("experiments").select("id,programme_id,name,compound_id,target_id")
    .eq("organisation_id", ctx.organisationId).order("created_at", { ascending: false });
  if (error) return { ok: false as const, message: "Could not load experiments across this workspace.", records: [] };
  return { ok: true as const, records: data ?? [] };
}

export async function listAssayObservations() {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error, records: [] };
  const records: Record<string, unknown>[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await ctx.supabase.from("assay_results").select("*")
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
  if (input.sourceAttestation !== true) return { ok: false as const, message: "Confirm that this entry is transcribed from an actual wet-lab observation and that the original source record is retained. This is an operator attestation, not instrument authentication." };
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
    provenance_metadata: { source: "manual_entry", operatorAttestation: true, attestationMeaning: "Operator attests transcription from an actual wet-lab record; instrument authenticity is not verified.", recordedAt: new Date().toISOString(), recordedBy: ctx.user.id }
  };
  const assayTable = ctx.supabase.from("assay_results") as unknown as { insert: (values: Record<string, unknown>) => { select: (columns: string) => { single: () => Promise<{ data: unknown; error: unknown }> } } };
  const { data, error } = await assayTable.insert(row).select("*").single();
  if (error) return { ok: false as const, message: "Could not save observation. Check linked records and workspace permissions." };
  revalidatePath("/assay-results");
  revalidatePath("/assay-qc");
  return { ok: true as const, record: data };
}

export async function deleteAssayObservation(id: string) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  const { data: links, error: linkError } = await ctx.supabase.from("research_project_record_links").select("id").eq("assay_result_id",id).eq("organisation_id",ctx.organisationId).limit(1);
  if(linkError)return {ok:false as const,message:"Could not verify project links. No observation was deleted."};
  if(links?.length)return {ok:false as const,message:"This assay observation is linked to a research project record. Resolve the project link before deleting it."};
  const { data, error } = await ctx.supabase.from("assay_results").delete().eq("id", id).eq("organisation_id", ctx.organisationId).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Observation could not be deleted. It may be referenced by an experiment, downstream evidence, or protected by workspace permissions." };
  revalidatePath("/assay-results");
  revalidatePath("/assay-qc");
  revalidatePath("/experiments");
  revalidatePath("/candidate-dossier");
  return { ok: true as const };
}


/**
 * Atomically persist a validated import batch. Rows may belong to multiple
 * experiments, but every referenced record must be inside this organisation.
 */
export async function createAssayObservationsBatch(inputs: AssayObservationInput[]) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!Array.isArray(inputs) || inputs.length === 0) return { ok: false as const, message: "Provide at least one observation." };
  if (inputs.some(x => x.sourceAttestation !== true)) return { ok: false as const, message: "Every imported row requires explicit wet-lab source attestation. No observations were saved." };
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
      quality_flag: "unreviewed", evidence_class: "observed", provenance_type: "measured_wet_lab", provenance_metadata: { source: "measured_import", operatorAttestation: input.sourceAttestation === true, attestationMeaning: "Operator attests rows represent actual wet-lab measurements and original source files are retained; instrument authenticity is not verified.", recordedAt: new Date().toISOString(), recordedBy: ctx.user.id }
    };
  });
  const assayTable = ctx.supabase.from("assay_results") as unknown as { insert: (values: Record<string, unknown>[]) => { select: (columns: string) => Promise<{data: unknown[] | null; error: unknown}> } };
  const { data, error } = await assayTable.insert(rows).select("*");
  if (error) return { ok: false as const, message: "The observation batch could not be saved. No partial import was reported as successful." };
  for (const path of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments"]) revalidatePath(path);
  return { ok: true as const, records: data ?? [], count: rows.length };
}


export async function generateComputationalAssayObservations(input: {
  experimentId: string;
  config: SimulationConfig;
  evidence: BioactivityEvidence[];
  provenanceType: Exclude<ProvenanceType, "measured_wet_lab">;
}) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  const { data: experiment, error } = await (ctx.supabase as any).from("experiments")
    .select("id,programme_id,name,compound_id,target_id,sample_manifest,assay_method_version_id")
    .eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (error || !experiment) return { ok: false as const, message: "Experiment not found in this organisation." };
  const manifest = experiment.sample_manifest as { plateFormat?: number; layoutVersion?: number; wells?: Array<Record<string, unknown>>; defaults?: Record<string, unknown> } | null;
  if (!manifest || manifest.plateFormat !== 96 || !Array.isArray(manifest.wells) || !manifest.wells.length) return { ok: false as const, message: "Save a 96-well plate layout before generating virtual observations." };
  const defaults = manifest.defaults ?? {};
  const endpointKey = String(defaults.readout ?? "").trim();
  const endpointUnit = String(defaults.readoutUnit ?? "").trim();
  if (!endpointKey || !endpointUnit) return { ok: false as const, message: "Set the assay endpoint and response unit in Plate Layout, then save the layout." };
  let endpointLabel = endpointKey;
  if (experiment.assay_method_version_id) {
    const { data: method, error: methodError } = await (ctx.supabase as any).from("assay_method_versions")
      .select("endpoint_definitions").eq("id", experiment.assay_method_version_id).eq("organisation_id", ctx.organisationId).maybeSingle();
    if (methodError || !method) return { ok: false as const, message: "The linked assay method version could not be loaded." };
    const definitions = Array.isArray(method.endpoint_definitions) ? method.endpoint_definitions as Array<{key?:string;label?:string}> : [];
    const match = definitions.find(item => String(item.key ?? "").toLowerCase() === endpointKey.toLowerCase() || String(item.label ?? "").toLowerCase() === endpointKey.toLowerCase());
    if (!match) return { ok: false as const, message: "The saved plate endpoint is not registered in the experiment assay method." };
    endpointLabel = String(match.label || match.key || endpointKey);
  }
  const assignments = manifest.wells.filter(w => typeof w.well === "string").map(w => ({
    wellId: String(w.well), sampleId: String(w.sampleId || w.label || w.well),
    concentration: w.concentration === "" || w.concentration == null ? null : Number(w.concentration),
    concentrationUnit: String(w.unit || defaults.concentrationUnit || input.config.concentrationUnit),
    replicate: Number(w.replicate || 1), controlRole: String(w.role || "test_sample"),
  }));
  let wells;
  try { wells = generateVirtualWells(assignments, input.config, input.evidence, input.provenanceType, endpointKey); }
  catch (e) { return { ok: false as const, message: e instanceof Error ? e.message : "Simulation parameters are invalid." }; }
  const compoundByWell = new Map(manifest.wells.map(w => [String(w.well), String(w.compoundId || experiment.compound_id || "")]));
  const rows = wells.map(w => ({
    organisation_id: ctx.organisationId, experiment_id: experiment.id, programme_id: experiment.programme_id,
    compound_id: compoundByWell.get(w.wellId) || experiment.compound_id || null, target_id: experiment.target_id,
    sample_id: w.sampleId, endpoint: endpointLabel, endpoint_key: endpointKey,
    assay_method_version_id: experiment.assay_method_version_id, value_numeric: w.response, unit: endpointUnit,
    concentration_numeric: w.concentration, concentration_unit: w.concentrationUnit,
    replicate_label: String(w.replicate), replicate_number: w.replicate, replicate_type: String(defaults.replicateType || "technical"),
    control_role: "test_sample", assay_conditions: { computational: true, plateLayoutVersion: manifest.layoutVersion ?? null },
    raw_data_reference: "Computational model; see provenance metadata",
    interpretation: "Predicted response only. Not a wet-lab measurement.",
    quality_flag: "unreviewed", evidence_class: "derived", provenance_type: input.provenanceType,
    provenance_metadata: { ...w.provenance, sourceWell: w.wellId, endpointKey, endpointLabel, responseUnit: endpointUnit,
      inputManifestVersion: manifest.layoutVersion ?? null, inputExperimentId: experiment.id, actorUserId: ctx.user.id },
    is_synthetic: false, well_id: w.wellId,
  }));
  const table = ctx.supabase.from("assay_results") as unknown as { insert: (values: Record<string, unknown>[]) => { select: (columns: string) => Promise<{ data: unknown[] | null; error: unknown }> } };
  const saved = await table.insert(rows).select("*");
  if (saved.error) return { ok: false as const, message: "Virtual observations could not be saved. Check the endpoint registration and provenance migration. No success was reported." };
  for (const path of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments"]) revalidatePath(path);
  return { ok: true as const, count: rows.length, records: saved.data ?? [], provenanceType: input.provenanceType };
}
