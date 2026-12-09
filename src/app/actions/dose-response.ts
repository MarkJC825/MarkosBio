"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function context() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Authentication required." as const };
  const db = supabase as unknown as { from: (table: string) => any };
  const { data: memberships, error } = await db.from("organisation_memberships")
    .select("organisation_id").eq("user_id", user.id);
  if (error || !memberships?.length) return { error: "No accessible research workspace." as const };
  if (memberships.length !== 1) return { error: "Select one active research workspace." as const };
  return { supabase: db, user, organisationId: memberships[0].organisation_id };
}

export async function listDoseResponseCurves(experimentId?: string) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error, records: [] };
  let query = ctx.supabase.from("dose_response_curves").select("*")
    .eq("organisation_id", ctx.organisationId).order("created_at", { ascending: false }).limit(200);
  if (experimentId) query = query.eq("experiment_id", experimentId);
  const { data, error } = await query;
  if (error) return { ok: false as const, message: "Could not load saved dose-response curves.", records: [] };
  return { ok: true as const, records: data ?? [] };
}

export async function saveDoseResponseCurve(input: {
  experimentId: string; compoundId?: string; targetId?: string;
  concentrationUnit: string; responseDefinition: string;
  observations: { concentration: number; response: number }[];
  sourceObservationIds?: string[];
  fitParameters: Record<string, number | boolean>;
  diagnostics: Record<string, unknown>;
}) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!input.experimentId || !input.concentrationUnit.trim() || !input.responseDefinition.trim()
      || input.observations.length < 4 || new Set(input.observations.map(p => p.concentration)).size < 4 || input.observations.some(p => !Number.isFinite(p.concentration) || p.concentration <= 0 || !Number.isFinite(p.response))
      || !input.fitParameters || typeof input.fitParameters !== "object") {
    return { ok: false as const, message: "A 4PL curve requires a valid experiment, unit, response definition, at least four observations across four distinct positive concentrations, and fitted parameters. Keep smaller datasets in the assay register; they cannot identify a four-parameter curve." };
  }
  const { data: experiment, error: experimentError } = await ctx.supabase.from("experiments")
    .select("id,programme_id").eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (experimentError || !experiment) return { ok: false as const, message: "The selected experiment is not accessible in this organisation." };
  const programmeId = (experiment as { programme_id: string | null }).programme_id;
  const sourceIds = [...new Set(input.sourceObservationIds ?? [])];
  if (sourceIds.length < 4) return { ok: false as const, message: "A saved experimental curve must reference at least four persisted source observations. Re-load observations from the assay register before saving." };
  const { data: sourceRows, error: sourceError } = await ctx.supabase.from("assay_results")
    .select("id,experiment_id,organisation_id,value_numeric,concentration_numeric,concentration_unit,provenance_type,is_synthetic,workspace_mode")
    .eq("organisation_id", ctx.organisationId).eq("experiment_id", input.experimentId).in("id", sourceIds);
  if (sourceError || !sourceRows || sourceRows.length !== sourceIds.length)
    return { ok: false as const, message: "One or more source observations are missing, inaccessible, or belong to another experiment. No curve was saved." };
  const allowed = new Set(["measured_wet_lab", "predicted_evidence_backed", "simulated_parametric"]);
  const provenance = [...new Set(sourceRows.map((row: any) => row.provenance_type))];
  if (sourceRows.some((row: any) => !row.provenance_type || !allowed.has(row.provenance_type) || row.is_synthetic === true))
    return { ok: false as const, message: "Source observations contain unknown provenance or synthetic demo records. They cannot be saved as an experimental curve." };
  if (provenance.length !== 1)
    return { ok: false as const, message: "A single dose-response curve cannot combine measured and simulated provenance classes." };
  const expectedPoints = sourceRows.map((row: any) => ({ concentration: Number(row.concentration_numeric), response: Number(row.value_numeric) }));
  const samePointSet = (left: typeof expectedPoints, right: typeof input.observations) => {
    const key = (point: { concentration: number; response: number }) => point.concentration + "|" + point.response;
    const aKeys = left.map(key).sort(); const bKeys = right.map(key).sort();
    return aKeys.length === bKeys.length && aKeys.every((value, index) => value === bKeys[index]);
  };
  if (!samePointSet(expectedPoints, input.observations))
    return { ok: false as const, message: "Curve observations do not exactly match the persisted source records. Reload the source observations and refit before saving." };
  if (sourceRows.some((row: any) => row.concentration_unit !== input.concentrationUnit))
    return { ok: false as const, message: "Source observations contain a different concentration unit. No curve was saved." };

  for (const [id, table, label] of [[input.compoundId, "compounds", "Compound"], [input.targetId, "targets", "Target"]] as const) {
    if (!id) continue;
    const { data: linked, error } = await ctx.supabase.from(table)
      .select("id,programme_id").eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
    if (error || !linked) return { ok: false as const, message: label + " is not accessible in this organisation." };
    const linkedProgramme = (linked as { programme_id: string | null }).programme_id;
    if (programmeId && linkedProgramme && programmeId !== linkedProgramme)
      return { ok: false as const, message: label + " belongs to a different research programme." };
  }
  const table = ctx.supabase.from("dose_response_curves" as never) as unknown as {
    insert: (row: Record<string, unknown>) => { select: (columns: string) => { single: () => Promise<{ data: unknown; error: unknown }> } }
  };
  const { data, error } = await table.insert({
    organisation_id: ctx.organisationId, programme_id: programmeId,
    experiment_id: input.experimentId, compound_id: input.compoundId || null,
    target_id: input.targetId || null, concentration_unit: input.concentrationUnit.trim(),
    response_definition: input.responseDefinition.trim(), observations: input.observations,
    source_observation_ids: sourceIds,
    diagnostics: { ...input.diagnostics, provenanceType: provenance[0], sourceObservationIds: sourceIds, provenanceVerifiedAtSave: true },
    fit_parameters: input.fitParameters, is_provisional: input.fitParameters.converged === false, created_by: ctx.user.id
  }).select("*").single();
  if (error) {
    const detail = error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
    return { ok: false as const, message: detail || "Supabase rejected the dose-response curve insert." };
  }
  revalidatePath("/dose-response");
  return { ok: true as const, record: data };
}
