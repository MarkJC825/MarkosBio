"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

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
    evidence_class: "observed"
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
