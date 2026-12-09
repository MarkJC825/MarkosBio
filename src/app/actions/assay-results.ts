"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { generateGeneralizedObservations, type GeneralizedSimulationConfig, type SimulationEvidence, type SimulationProvenance, type SimulationAssignment } from "@/lib/simulation-engine";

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
  const { data, error } = await ctx.supabase.from("experiments").select("id,programme_id,name,compound_id,target_id,sample_manifest")
    .eq("organisation_id", ctx.organisationId).order("created_at", { ascending: false });
  if (error) return { ok: false as const, message: "Could not load experiments across this workspace.", records: [] };
  return { ok: true as const, records: (data ?? []) as unknown as Record<string, unknown>[] };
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
  const { data: experiment, error } = await (ctx.supabase as any).from("experiments")
    .select("id,programme_id,name,compound_id,target_id,sample_manifest,assay_method_version_id")
    .eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (error || !experiment) return { ok: false as const, message: "Experiment not found in this organisation." };

  const manifest = experiment.sample_manifest as {
    plateFormat?: number; layoutVersion?: number;
    wells?: Array<Record<string, unknown>>;
    defaults?: Record<string, unknown>;
  } | null;
  const defaults = manifest?.defaults ?? {};
  const endpoint = input.config.endpoint.trim();
  const responseUnit = input.config.responseUnit.trim();
  if (experiment.assay_method_version_id) {
    const { data: method, error: methodError } = await (ctx.supabase as any).from("assay_method_versions")
      .select("endpoint_definitions").eq("id", experiment.assay_method_version_id)
      .eq("organisation_id", ctx.organisationId).maybeSingle();
    if (methodError || !method) return { ok: false as const, message: "The linked assay method version could not be loaded." };
    const definitions = Array.isArray(method.endpoint_definitions)
      ? method.endpoint_definitions as Array<{key?:string;label?:string;unit?:string}> : [];
    const match = definitions.find(item =>
      String(item.key ?? "").toLowerCase() === endpoint.toLowerCase()
      || String(item.label ?? "").toLowerCase() === endpoint.toLowerCase());
    if (!match) return { ok: false as const, message: "The selected endpoint is not registered in the experiment assay method." };
  }

  let assignments: SimulationAssignment[] = [];
  const savedWells = Array.isArray(manifest?.wells) ? manifest.wells : [];
  if (savedWells.length) {
    assignments = savedWells
      .filter(w => String(w.role || "test_sample") === "test_sample")
      .map(w => ({
        wellCoordinate: String(w.well || ""),
        sampleId: String(w.sampleId || w.label || w.well || ""),
        concentration: Number(w.concentration),
        concentrationUnit: String(w.unit || defaults.concentrationUnit || input.config.concentrationUnit),
        replicate: Number(w.replicate || 1),
        compoundId: String(w.compoundId || experiment.compound_id || "") || null,
        targetId: String(experiment.target_id || "") || null,
      }));
  } else {
    const concentrations = input.fallbackConcentrations ?? [];
    const replicates = input.fallbackReplicates ?? 3;
    if (!concentrations.length || !Number.isInteger(replicates) || replicates < 1) {
      return { ok: false as const, message: "No saved 96-well assignments exist. Provide a positive dilution series and replicate count to generate an inline virtual plate." };
    }
    if (concentrations.length * replicates > 96) {
      return { ok: false as const, message: "The requested dilution series exceeds the 96-well plate capacity." };
    }
    const rows = "ABCDEFGH";
    for (let i = 0; i < concentrations.length * replicates; i++) {
      assignments.push({
        wellCoordinate: rows[Math.floor(i / 12)] + String(i % 12 + 1),
        sampleId: "SIM-" + String(Math.floor(i / replicates) + 1).padStart(2, "0") + "-R" + String(i % replicates + 1),
        concentration: concentrations[Math.floor(i / replicates)],
        concentrationUnit: input.config.concentrationUnit,
        replicate: i % replicates + 1,
        compoundId: experiment.compound_id || null,
        targetId: experiment.target_id || null,
      });
    }
  }

  let simulated;
  try {
    simulated = generateGeneralizedObservations(assignments, input.config, input.provenanceType, input.evidence);
  } catch (cause) {
    return { ok: false as const, message: cause instanceof Error ? cause.message : "Simulation parameters are invalid." };
  }

  const rows = simulated.map(w => ({
    organisation_id: ctx.organisationId,
    experiment_id: experiment.id,
    programme_id: experiment.programme_id,
    compound_id: w.compoundId || experiment.compound_id || null,
    target_id: w.targetId || experiment.target_id || null,
    sample_id: w.sampleId,
    endpoint,
    endpoint_key: endpoint,
    assay_method_version_id: experiment.assay_method_version_id,
    value_numeric: w.value,
    unit: responseUnit,
    concentration_numeric: w.concentration,
    concentration_unit: w.concentrationUnit,
    replicate_label: String(w.replicate),
    replicate_number: w.replicate,
    replicate_type: String(defaults.replicateType || "technical"),
    control_role: "test_sample",
    assay_conditions: { computational: true, plateLayoutVersion: manifest?.layoutVersion ?? null },
    raw_data_reference: "Computational model; see simulation_manifest",
    interpretation: "Simulated response only. Not a wet-lab measurement.",
    quality_flag: "unreviewed",
    evidence_class: "derived",
    provenance_type: input.provenanceType,
    provenance_metadata: { simulationManifest: w.simulationManifest, actorUserId: ctx.user.id },
    simulation_manifest: w.simulationManifest,
    well_coordinate: w.wellCoordinate,
    is_excluded: false,
    is_synthetic: false,
    well_id: w.wellCoordinate,
  }));

  const assayTable = ctx.supabase.from("assay_results") as unknown as {
    insert: (values: Record<string, unknown>[]) => {
      select: (columns: string) => Promise<{ data: unknown[] | null; error: unknown }>
    }
  };
  const saved = await assayTable.insert(rows).select("*");
  if (saved.error) return { ok: false as const, message: "Virtual observations could not be saved. Confirm migration 0067 is applied and the endpoint is permitted." };
  for (const route of ["/assay-results", "/assay-qc", "/assay-analysis", "/dose-response", "/experiments"]) revalidatePath(route);
  return { ok: true as const, count: rows.length, records: saved.data ?? [], provenanceType: input.provenanceType };
}
