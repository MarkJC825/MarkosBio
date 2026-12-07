"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type DiseaseInvestigationInput = {
  id?: string;
  name: string;
  disease: string;
  pathogen?: string;
  pathogenType?: string;
  geographicScope?: string;
  population?: string;
  researchQuestion?: string;
  evidenceSummary?: string;
  sourceReferences?: string;
  confidence?: string;
  priority?: string;
  status?: string;
  createdAt?: string;
  programmeId?: string;
  programmeIds?: string[];
  scenarioKey?: string;
};

async function context() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in before using the research database." as const };
  const { data, error } = await supabase.from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  if (error) return { error: "Could not resolve your research workspace." as const };
  const memberships = data as unknown as { organisation_id: string }[];
  if (!memberships.length) return { error: "No research workspace is linked to this account. Complete workspace onboarding first." as const };
  if (memberships.length !== 1) return { error: "This account belongs to multiple workspaces. Select an active workspace before continuing." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}

function mapInput(input: DiseaseInvestigationInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    name: input.name.trim(),
    disease: input.disease.trim(),
    pathogen: input.pathogen?.trim() || null,
    pathogen_type: input.pathogenType === "fictional_virus" ? "virus" : input.pathogenType || "unknown",
    geographic_scope: input.geographicScope?.trim() || null,
    population: input.population?.trim() || null,
    research_question: input.researchQuestion?.trim() || null,
    evidence_summary: input.evidenceSummary?.trim() || null,
    source_references: input.sourceReferences?.trim() || null,
    confidence: input.confidence || "unassessed",
    priority: input.priority || "routine",
    status: input.status || "proposed",
    ...(input.programmeId ? { programme_id: input.programmeId } : {}),
    ...(input.scenarioKey ? { scenario_key: input.scenarioKey } : {}),
    ...(input.createdAt ? { created_at: input.createdAt } : {}),
  };
}

export async function listDiseaseInvestigations(programmeId?: string) {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  let selectedProgrammeId = programmeId;
  if (selectedProgrammeId === undefined) {
    const { data: preference, error: preferenceError } = await (c.supabase as any).from("user_workspace_preferences")
      .select("active_programme_id").eq("user_id", c.user.id).eq("organisation_id", c.organisationId).maybeSingle();
    if (preferenceError) return { ok: false as const, message: "Could not resolve the active programme." };
    selectedProgrammeId = preference?.active_programme_id ?? null;
  }
  if (selectedProgrammeId && selectedProgrammeId !== "all") {
    const { data: programme, error: programmeError } = await c.supabase.from("programmes").select("id")
      .eq("id", selectedProgrammeId).eq("organisation_id", c.organisationId).maybeSingle();
    if (programmeError || !programme) return { ok: false as const, message: "The selected programme is not available in this workspace." };
  }
  const db = c.supabase as any;
  let linkQuery = db.from("disease_investigation_programmes")
    .select("disease_investigation_id,programme_id")
    .eq("organisation_id", c.organisationId);
  if (selectedProgrammeId && selectedProgrammeId !== "all") linkQuery = linkQuery.eq("programme_id", selectedProgrammeId);
  const { data: links, error: linkError } = await linkQuery;
  if (linkError) return { ok: false as const, message: "Could not load investigation programme links." };
  const selectedLinks = (links ?? []) as Array<{ disease_investigation_id: string; programme_id: string }>;
  const investigationIds = [...new Set(selectedLinks.map(link => link.disease_investigation_id))];
  const allLinksResult = investigationIds.length
    ? await db.from("disease_investigation_programmes").select("disease_investigation_id,programme_id")
        .eq("organisation_id", c.organisationId).in("disease_investigation_id", investigationIds)
    : { data: [], error: null };
  if (allLinksResult.error) return { ok: false as const, message: "Could not load all programme links for the selected investigations." };
  const programmeIdsByInvestigation = new Map<string, string[]>();
  for (const link of (allLinksResult.data ?? []) as Array<{ disease_investigation_id: string; programme_id: string }>) {
    const existing = programmeIdsByInvestigation.get(link.disease_investigation_id) ?? [];
    existing.push(link.programme_id);
    programmeIdsByInvestigation.set(link.disease_investigation_id, existing);
  }
  const { data: linkedRecords, error: recordsError } = investigationIds.length
    ? await c.supabase.from("disease_investigations").select("*")
        .eq("organisation_id", c.organisationId).in("id", investigationIds)
    : { data: [], error: null };
  if (recordsError) return { ok: false as const, message: "Could not load disease investigations from Supabase." };
  const records: Array<Record<string, any>> = ((linkedRecords ?? []) as Array<Record<string, any>>).map(record => ({
    ...record,
    programme_ids: programmeIdsByInvestigation.get(record.id) ?? [],
  }));
  if (!selectedProgrammeId || selectedProgrammeId === "all") {
    const { data: unlinked, error: unlinkedError } = await c.supabase.from("disease_investigations")
      .select("*").eq("organisation_id", c.organisationId).is("programme_id", null);
    if (unlinkedError) return { ok: false as const, message: "Could not load unassigned investigations." };
    for (const record of (unlinked ?? []) as Array<Record<string, any>>) {
      if (!records.some(existing => existing.id === record.id)) records.push({ ...record, programme_ids: [] });
    }
  }
  records.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { ok: true as const, records };
}

export async function createDiseaseInvestigation(input: DiseaseInvestigationInput) {
  if (!input.name?.trim() || !input.disease?.trim()) return { ok: false as const, message: "Investigation title and disease are required." };
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const { data: preference, error: preferenceError } = await (c.supabase as any).from("user_workspace_preferences")
    .select("active_programme_id").eq("user_id", c.user.id).eq("organisation_id", c.organisationId).maybeSingle();
  if (preferenceError) return { ok: false as const, message: "Could not resolve the active programme. Nothing was saved." };
  const requestedProgrammeIds = [...new Set((input.programmeIds?.length ? input.programmeIds : [input.programmeId || preference?.active_programme_id || ""]).filter(Boolean))];
  if (!requestedProgrammeIds.length) return { ok: false as const, message: "Select at least one research programme before saving this investigation." };
  if (requestedProgrammeIds.length > 20) return { ok: false as const, message: "An investigation can be linked to a maximum of 20 programmes." };
  const { data: programmes, error: programmeError } = await c.supabase.from("programmes").select("id").eq("organisation_id", c.organisationId).in("id", requestedProgrammeIds);
  if (programmeError || !programmes || programmes.length !== requestedProgrammeIds.length) return { ok: false as const, message: "One or more selected programmes are unavailable in this workspace. Nothing was saved." };
  const programmeId = input.programmeId && requestedProgrammeIds.includes(input.programmeId) ? input.programmeId : requestedProgrammeIds[0];
  const table = c.supabase.from("disease_investigations" as never) as unknown as {
    insert: (row: Record<string, unknown>) => {
      select: (columns: string) => { single: () => Promise<{ data: unknown; error: unknown }> }
    }
  };
  const { data, error } = await table.insert({
    ...mapInput({ ...input, programmeId }), organisation_id: c.organisationId, created_by: c.user.id,
  }).select("*").single();
  if (error || !data) return { ok: false as const, message: "Could not save the investigation. Check your workspace permissions and field values." };
  const associationRows = requestedProgrammeIds.map(selectedId => ({
    organisation_id: c.organisationId, disease_investigation_id: (data as { id: string }).id,
    programme_id: selectedId, created_by: c.user.id,
  }));
  const { error: associationError } = await (c.supabase as any).from("disease_investigation_programmes").insert(associationRows);
  if (associationError) {
    await c.supabase.from("disease_investigations").delete().eq("id", (data as { id: string }).id).eq("organisation_id", c.organisationId);
    return { ok: false as const, message: "The investigation could not be linked to every selected programme. The incomplete save was rolled back; please retry." };
  }
  revalidatePath("/disease-intelligence");
  return { ok: true as const, record: data };
}

export async function listDiseaseProgrammeOptions() {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const { data, error } = await c.supabase.from("programmes").select("id,name")
    .eq("organisation_id", c.organisationId).order("name", { ascending: true });
  if (error) return { ok: false as const, message: "Could not load research programmes." };
  return { ok: true as const, programmes: data ?? [] };
}

export async function updateDiseaseInvestigation(input: DiseaseInvestigationInput & { id: string }) {
  if (!input.id || !input.name?.trim() || !input.disease?.trim()) return { ok: false as const, message: "Investigation ID, title and disease are required." };
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const requested = [...new Set((input.programmeIds ?? []).filter(Boolean))];
  if (!requested.length || requested.length > 20) return { ok: false as const, message: "Select between 1 and 20 research programmes." };
  const { data: programmes, error: programmeError } = await c.supabase.from("programmes").select("id")
    .eq("organisation_id", c.organisationId).in("id", requested);
  if (programmeError || !programmes || programmes.length !== requested.length) return { ok: false as const, message: "One or more selected programmes are not available in this workspace." };
  const primaryProgrammeId = input.programmeId && requested.includes(input.programmeId) ? input.programmeId : requested[0];
  const { data: existing, error: existingError } = await c.supabase.from("disease_investigations").select("id")
    .eq("id", input.id).eq("organisation_id", c.organisationId).maybeSingle();
  if (existingError || !existing) return { ok: false as const, message: "Investigation not found or access denied." };
  const { data: updated, error: updateError } = await (c.supabase as any).from("disease_investigations")
    .update({ ...mapInput({ ...input, programmeId: primaryProgrammeId }), updated_at: new Date().toISOString() })
    .eq("id", input.id).eq("organisation_id", c.organisationId).select("*").maybeSingle();
  if (updateError || !updated) return { ok: false as const, message: "Investigation details could not be updated." };
  const { error: linkError } = await (c.supabase as any).from("disease_investigation_programmes")
    .upsert(requested.map(programme_id => ({ organisation_id: c.organisationId, disease_investigation_id: input.id, programme_id, created_by: c.user.id })),
      { onConflict: "disease_investigation_id,programme_id", ignoreDuplicates: true });
  if (linkError) return { ok: false as const, message: "Investigation details were updated, but its programme links could not all be saved. An administrator should reconcile its links." };
  const { error: removeError } = await (c.supabase as any).from("disease_investigation_programmes")
    .delete().eq("organisation_id", c.organisationId).eq("disease_investigation_id", input.id).not("programme_id", "in", "(" + requested.join(",") + ")");
  if (removeError) return { ok: false as const, message: "Investigation and added programme links were saved, but removed programme links could not be cleared. An administrator should reconcile its links." };
  revalidatePath("/disease-intelligence");
  revalidatePath("/targets");
  revalidatePath("/biological-intelligence");
  return { ok: true as const, record: updated };
}

export async function deleteDiseaseInvestigation(id: string) {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const dependencies=[["targets","disease_investigation_id"],["biological_records","disease_investigation_id"],["vaccine_research_records","disease_investigation_id"],["diagnostic_research_records","disease_investigation_id"],["immunoinformatics_analyses","disease_investigation_id"],["pathogen_variants","disease_investigation_id"],["research_project_record_links","disease_investigation_id"],["research_projects","disease_investigation_id"]] as const;
  for(const [table,column] of dependencies){
    const {count,error:dependencyError}=await c.supabase.from(table).select("id",{count:"exact",head:true}).eq(column,id).eq("organisation_id",c.organisationId);
    if(dependencyError)return {ok:false as const,message:"Could not verify linked targets, biological evidence, variants or projects. Nothing was deleted; check workspace access and retry."};
    if((count??0)>0)return {ok:false as const,message:"This investigation is referenced by targets, biological evidence, pathogen variants, vaccine/diagnostic or immunoinformatics research, or a project. Resolve those dependencies before deleting it."};
  }
  const { data, error } = await c.supabase.from("disease_investigations").delete()
    .eq("id", id).eq("organisation_id", c.organisationId).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "This investigation could not be deleted. It may be protected by linked evidence, workspace permissions or an audit constraint." };
  revalidatePath("/disease-intelligence");
  revalidatePath("/targets");
  revalidatePath("/biological-intelligence");
  revalidatePath("/candidate-dossier");
  revalidatePath("/vaccine-research");
  revalidatePath("/diagnostic-research");
  revalidatePath("/immunoinformatics");
  return { ok: true as const };
}

export async function importDiseaseInvestigations(inputs: DiseaseInvestigationInput[], programmeId?: string) {
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 500) {
    return { ok: false as const, message: "Select between 1 and 500 legacy investigations to transfer." };
  }
  if (inputs.some(x => !x.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x.id) || !x.name?.trim() || !x.disease?.trim())) {
    return { ok: false as const, message: "A legacy record has an invalid UUID, title or disease. Nothing was transferred." };
  }
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const { data: preference, error: preferenceError } = await (c.supabase as any).from("user_workspace_preferences")
    .select("active_programme_id").eq("user_id", c.user.id).eq("organisation_id", c.organisationId).maybeSingle();
  if (preferenceError) return { ok: false as const, message: "Could not resolve the active programme. Nothing was transferred." };
  const selectedProgrammeId = programmeId || preference?.active_programme_id || null;
  if (!selectedProgrammeId) return { ok: false as const, message: "Select an Active Programme before transferring legacy investigations." };
  const { data: programme, error: programmeError } = await c.supabase.from("programmes").select("id").eq("id", selectedProgrammeId).eq("organisation_id", c.organisationId).maybeSingle();
  if (programmeError || !programme) return { ok: false as const, message: "The selected programme is not available in this workspace. No records were transferred." };
  const rows = inputs.map(input => ({
    ...mapInput({ ...input, programmeId: selectedProgrammeId }), organisation_id: c.organisationId, created_by: c.user.id,
  }));
  const table = c.supabase.from("disease_investigations" as never) as unknown as {
    upsert: (values: Record<string, unknown>[], options: { onConflict: string; ignoreDuplicates: boolean }) => Promise<{ error: unknown }>
  };
  const { error } = await table.upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) return { ok: false as const, message: "The transfer did not complete. Your browser copy has been retained." };
  const { count, error: verifyError } = await c.supabase.from("disease_investigations").select("id", { count: "exact", head: true })
    .eq("organisation_id", c.organisationId).in("id", inputs.map(x => x.id!));
  if (verifyError || count !== inputs.length) return { ok: false as const, message: "Transfer submitted but verification did not confirm every record. Your browser copy has been retained; retry safely." };
  const linkRows = inputs.map(input => ({ organisation_id: c.organisationId, disease_investigation_id: input.id!, programme_id: selectedProgrammeId, created_by: c.user.id }));
  const { error: linkError } = await (c.supabase as any).from("disease_investigation_programmes")
    .upsert(linkRows, { onConflict: "disease_investigation_id,programme_id", ignoreDuplicates: true });
  if (linkError) return { ok: false as const, message: "Legacy records were transferred, but their programme links could not be confirmed. Your browser copies have been retained." };
  revalidatePath("/disease-intelligence");
  return { ok: true as const, count };
}
