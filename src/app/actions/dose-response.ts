"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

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
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return { ok: false as const, message: "Secure saved-curve retrieval is not configured on the server.", records: [] };
  // Authenticated organisation membership is checked above. Bypass workspace-mode RLS
  // so sandbox twins are included, while retaining the exact experiment filter.
  const adminDb = createSupabaseClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  let query = adminDb.from("dose_response_curves").select("*")
    .eq("organisation_id", ctx.organisationId).order("created_at", { ascending: false }).limit(200);
  if (experimentId) query = query.eq("experiment_id", experimentId);
  const { data, error } = await query;
  if (error) return { ok: false as const, message: "Could not load saved dose-response curves: " + error.message, records: [] };
  return { ok: true as const, records: data ?? [] };
}

export async function saveDoseResponseCurve(input: {
  experimentId: string; compoundId?: string; targetId?: string;
  concentrationUnit: string; responseDefinition: string;
  observations: { concentration: number; response: number }[];
  fitParameters: Record<string, number | boolean>;
  diagnostics: Record<string, unknown>;
  provenanceType?: string;
}) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!input.experimentId || !input.concentrationUnit.trim() || !input.responseDefinition.trim()
      || input.observations.length < 4 || new Set(input.observations.map(p => p.concentration)).size < 4 || input.observations.some(p => !Number.isFinite(p.concentration) || p.concentration <= 0 || !Number.isFinite(p.response))
      || !input.fitParameters || typeof input.fitParameters !== "object") {
    return { ok: false as const, message: "A 4PL curve requires a valid experiment, unit, response definition, at least four observations across four distinct positive concentrations, and fitted parameters. Keep smaller datasets in the assay register; they cannot identify a four-parameter curve." };
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return { ok: false as const, message: "Secure dose-response persistence is not configured on the server." };
  // Sandbox experiments are intentionally hidden by the active workspace RLS selector.
  // Resolve them only after authenticating the user and verifying organisation membership.
  const adminDb = createSupabaseClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } }) as any;
  const { data: experiment, error: experimentError } = await adminDb.from("experiments")
    .select("id,organisation_id,programme_id,workspace_mode")
    .eq("id", input.experimentId).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (experimentError || !experiment || experiment.organisation_id !== ctx.organisationId)
    return { ok: false as const, message: "The selected experiment is not accessible in this organisation. Confirm that the sandbox twin belongs to the same research workspace." };
  const programmeId = (experiment as { programme_id: string | null }).programme_id;
  if (input.provenanceType && !["measured_wet_lab","simulated_tier1_literature","simulated_tier2_qsar","simulated_tier3_variant","simulated_tier4_parametric","simulated_parametric","predicted_evidence_backed"].includes(input.provenanceType)) return { ok: false as const, message: "Unsupported dose-response provenance type." };
  for (const [id, table, label] of [[input.compoundId, "compounds", "Compound"], [input.targetId, "targets", "Target"]] as const) {
    if (!id) continue;
    const { data: linked, error } = await adminDb.from(table)
      .select("id,programme_id").eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
    if (error || !linked) return { ok: false as const, message: label + " is not accessible in this organisation." };
    const linkedProgramme = (linked as { programme_id: string | null }).programme_id;
    if (programmeId && linkedProgramme && programmeId !== linkedProgramme)
      return { ok: false as const, message: label + " belongs to a different research programme." };
  }
  const table = adminDb.from("dose_response_curves") as unknown as {
    insert: (row: Record<string, unknown>) => { select: (columns: string) => { single: () => Promise<{ data: unknown; error: unknown }> } }
  };
  const { data, error } = await table.insert({
    organisation_id: experiment.organisation_id, programme_id: programmeId,
    experiment_id: input.experimentId, compound_id: input.compoundId || null,
    target_id: input.targetId || null, concentration_unit: input.concentrationUnit.trim(),
    response_definition: input.responseDefinition.trim(), observations: input.observations,
    fit_parameters: input.fitParameters, is_provisional: input.fitParameters.converged === false, diagnostics: input.diagnostics,
    workspace_mode: experiment.workspace_mode === "sandbox" ? "sandbox" : "live",
    provenance_type: input.provenanceType || "measured_wet_lab", created_by: ctx.user.id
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


export async function deleteDoseResponseCurve(curveId: string) {
  const ctx = await context();
  if ("error" in ctx) return { ok: false as const, message: ctx.error };
  if (!curveId) return { ok: false as const, message: "Select a saved curve to delete." };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return { ok: false as const, message: "Secure saved-curve deletion is not configured on the server." };
  const adminDb = createSupabaseClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await adminDb.from("dose_response_curves").delete()
    .eq("id", curveId).eq("organisation_id", ctx.organisationId).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Saved curve not found in this research organisation or deletion is not permitted." };
  revalidatePath("/dose-response");
  revalidatePath("/candidate-dossier");
  revalidatePath("/evidence-relationships");
  return { ok: true as const, deletedId: data.id };
}
