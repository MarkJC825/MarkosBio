"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type RegistryKey = "programmes" | "targets" | "compounds" | "evidence" | "experiments" | "screenJobs" | "candidateAssessments";

type InputRecord = Record<string, unknown>;

const TABLES: Record<RegistryKey, { table: string; fields: Record<string, string>; required: string[]; path: string }> = {
  programmes: {
    table: "programmes",
    fields: { name: "name", diseaseArea: "disease_area", question: "research_question", rationale: "scientific_rationale", stage: "discovery_stage", status: "status", methodology: "research_methodology", objectives: "research_objectives", questions: "research_questions", hypothesis: "research_hypothesis" },
    required: ["name"],
    path: "/programmes",
  },
  targets: {
    table: "targets",
    fields: { programmeId: "programme_id", name: "preferred_name", variant: "variant_construct", gene: "gene_symbol", organism: "organism", taxonId: "taxon_id", uniprot: "uniprot_accession", targetClass: "target_class", proteinSequence: "protein_sequence", sequenceChecksum: "sequence_checksum", diseaseInvestigationId: "disease_investigation_id", structureAccession: "structure_accession", structureSource: "structure_source", structureVersion: "structure_version", rationale: "biological_rationale", evidenceStatus: "validation_status" },
    required: ["name", "organism"],
    path: "/targets",
  },
  compounds: {
    table: "compounds",
    fields: { programmeId: "programme_id", name: "preferred_name", smiles: "submitted_smiles", canonicalSmiles: "canonical_smiles", isomericSmiles: "isomeric_smiles", inchi: "inchi", inchiKey: "inchikey", formula: "molecular_formula", molecularWeight: "molecular_weight", formalCharge: "formal_charge", source: "source_type", reference: "source_reference", evidenceStatus: "evidence_class", notes: "notes", structureVersion: "structure_standardisation_version", lipinskiStatus: "lipinski_rule_of_five" },
    required: ["name"],
    path: "/compounds",
  },
  evidence: {
    table: "evidence_sources",
    fields: { programmeId: "programme_id", title: "title", type: "source_type", doi: "doi", url: "url", year: "publication_year", summary: "abstract_or_summary" },
    required: ["title", "type"],
    path: "/library",
  },
  experiments: {
    table: "experiments",
    fields: { programmeId: "programme_id", name: "name", type: "experiment_type", protocolId: "protocol_record_id", protocol: "protocol_name", protocolName: "protocol_name", protocolVersion: "protocol_version", system: "biological_system", controls: "controls", conditions: "conditions", replicates: "replicate_design", status: "status", result: "result_summary", limitations: "limitations", deviations: "deviations", date: "performed_on", sampleManifest: "sample_manifest", assayMethodVersionId: "assay_method_version_id" },
    required: ["name", "type"],
    path: "/experiments",
  },
  screenJobs: {
    table: "screening_jobs",
    fields: { programmeId: "programme_id", targetId: "target_id", name: "name", method: "method", software: "software_name", softwareVersion: "software_version", parameters: "parameters", compoundSet: "input_dataset_name", datasetVersion: "input_dataset_version", datasetChecksum: "input_dataset_checksum", protocol: "protocol_reference", status: "status" },
    required: ["name", "method"],
    path: "/screening",
  },
  candidateAssessments: {
    table: "candidate_assessments",
    fields: { programmeId: "programme_id", compoundId: "compound_id", assessmentStage: "assessment_stage", decision: "decision", rationale: "rationale", evidenceSummary: "evidence_summary", knownLiabilities: "known_liabilities", unresolvedQuestions: "unresolved_questions" },
    required: ["programmeId", "compoundId", "assessmentStage", "decision", "rationale"],
    path: "/decisions",
  },
};

function toDatabase(key: RegistryKey, input: InputRecord) {
  const config = TABLES[key];
  const output: InputRecord = {};
  for (const [source, target] of Object.entries(config.fields)) {
    const value = input[source];
    if (value === undefined || value === "") continue;
    if (value === null) { output[target] = null; continue; }
    if (["controls", "conditions", "replicates", "parameters", "evidenceSummary", "sampleManifest"].includes(source)) {
      output[target] = typeof value === "string" ? { text: value } : value;
    } else if (["knownLiabilities", "unresolvedQuestions"].includes(source)) {
      output[target] = Array.isArray(value) ? value : String(value).split("\n").map(item => item.trim()).filter(Boolean);
    } else if (["year", "molecularWeight"].includes(source) && value !== null) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) output[target] = parsed;
    } else if (source === "formalCharge") {
      const parsed = Number(value);
      if (Number.isInteger(parsed)) output[target] = parsed;
    } else {
      output[target] = value;
    }
  }
  return output;
}

async function getWorkspaceContext() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Authentication required." as const };
  const { data: membershipRows, error } = await supabase
    .from("organisation_memberships")
    .select("organisation_id")
    .eq("user_id", user.id);
  const memberships = (membershipRows ?? []) as unknown as { organisation_id: string }[];
  if (error) return { error: "Could not resolve your research organisation." as const };
  if (!memberships?.length) return { error: "No research workspace is linked to this account. Complete workspace onboarding first." as const };
  if (memberships.length !== 1) return { error: "This account belongs to multiple workspaces. Select an active workspace before editing records." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}


async function getActiveProgrammeId(context: { supabase: Awaited<ReturnType<typeof createClient>>; user: { id: string }; organisationId: string }) {
  const { data, error } = await (context.supabase as any).from("user_workspace_preferences")
    .select("active_programme_id").eq("user_id", context.user.id)
    .eq("organisation_id", context.organisationId).maybeSingle();
  if (error) return { ok: false as const, message: "Could not resolve the active programme." };
  return { ok: true as const, programmeId: (data?.active_programme_id as string | null) ?? null };
}

async function retryPendingProgrammeStorageCleanup(context: { supabase: Awaited<ReturnType<typeof createClient>>; organisationId: string }) {
  const { data: pending, error: listError } = await (context.supabase as any).rpc("list_programme_storage_cleanup_queue", {
    p_organisation_id: context.organisationId,
  });
  if (listError || !Array.isArray(pending) || !pending.length) return;
  for (const item of pending as { id: string; bucket_id: string; object_path: string }[]) {
    const { error } = await context.supabase.storage.from(item.bucket_id).remove([item.object_path]);
    await (context.supabase as any).rpc("resolve_programme_storage_cleanup_item", {
      p_id: item.id,
      p_error: error?.message ?? null,
    });
  }
}

async function writeAudit(context: { supabase: Awaited<ReturnType<typeof createClient>>; user: { id: string }; organisationId: string }, action: string, entityType: string, entityId: string, summary: Record<string, unknown>) {
  const auditTable = context.supabase.from("audit_events") as unknown as { insert: (values: Record<string, unknown>) => Promise<{ error: unknown }> };
  const { error } = await auditTable.insert({
    organisation_id: context.organisationId,
    actor_id: context.user.id,
    action,
    entity_type: entityType,
    entity_id: entityId,
    change_summary: summary,
  });
  return !error;
}

export async function listResearchRecords(key: RegistryKey) {
  const config = TABLES[key];
  if (!config) return { ok: false as const, message: "Unsupported registry." };
  const context = await getWorkspaceContext();
  if ("error" in context) return { ok: false as const, message: context.error };
  await retryPendingProgrammeStorageCleanup(context);
  const active = await getActiveProgrammeId(context);
  if (!active.ok) return { ok: false as const, message: active.message };
  let query = context.supabase.from(config.table as never).select("*").eq("organisation_id", context.organisationId);
  if (key !== "programmes" && active.programmeId) query = query.eq("programme_id", active.programmeId) as typeof query;
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) return { ok: false as const, message: "Could not load records from the research database." };
  return { ok: true as const, records: data ?? [] };
}

export async function createResearchRecord(key: RegistryKey, input: InputRecord) {
  const config = TABLES[key];
  if (!config) return { ok: false as const, message: "Unsupported registry." };
  for (const field of config.required) {
    if (input[field] === undefined || String(input[field]).trim() === "") {
      return { ok: false as const, message: `Required field missing: ${field}.` };
    }
  }
  const context = await getWorkspaceContext();
  if ("error" in context) return { ok: false as const, message: context.error };
  const active = await getActiveProgrammeId(context);
  if (!active.ok) return { ok: false as const, message: active.message };
  let programmeId: string | null = null;
  if (key !== "programmes") {
    programmeId = typeof input.programmeId === "string" && input.programmeId ? input.programmeId : active.programmeId;
    if (!programmeId) return { ok: false as const, message: "Select an active programme before saving this research record. This prevents unlinked records." };
    const { data: programme, error: programmeError } = await context.supabase.from("programmes")
      .select("id").eq("id", programmeId).eq("organisation_id", context.organisationId).maybeSingle();
    if (programmeError || !programme) return { ok: false as const, message: "The selected programme does not belong to this workspace." };
  }
  if (key === "compounds") {
    type CompoundIdentity = { id: string; preferred_name: string; inchikey: string | null; canonical_smiles: string | null };
    const inchikey = typeof input.inchiKey === "string" ? input.inchiKey.trim().toUpperCase() : "";
    const canonical = typeof input.canonicalSmiles === "string" ? input.canonicalSmiles.trim() : "";
    const matches: CompoundIdentity[] = [];
    if (inchikey) {
      const { data, error } = await context.supabase.from("compounds")
        .select("id,preferred_name,inchikey,canonical_smiles")
        .eq("organisation_id", context.organisationId).ilike("inchikey", inchikey).limit(5);
      if (error) return { ok: false as const, message: "Could not verify chemical identity against the workspace. No compound was created." };
      matches.push(...((data ?? []) as CompoundIdentity[]));
    }
    if (canonical) {
      const { data, error } = await context.supabase.from("compounds")
        .select("id,preferred_name,inchikey,canonical_smiles")
        .eq("organisation_id", context.organisationId).eq("canonical_smiles", canonical).limit(5);
      if (error) return { ok: false as const, message: "Could not verify chemical identity against the workspace. No compound was created." };
      matches.push(...((data ?? []) as CompoundIdentity[]));
    }
    const existing = matches[0];
    if (existing) return { ok: false as const, duplicate: true as const, existingRecord: existing, message: "This chemical structure is already registered in this workspace. Open the existing compound instead of creating a duplicate." };
  }
  const row: InputRecord = { ...toDatabase(key, input), organisation_id: context.organisationId };
  if (key !== "programmes") row.programme_id = programmeId;
  if (key !== "candidateAssessments") row.created_by = context.user.id;
  const registryTable = context.supabase.from(config.table as never) as unknown as { insert: (values: InputRecord) => { select: (columns: string) => { single: () => Promise<{ data: unknown; error: { message: string } | null }> } } };
  const { data, error } = await registryTable.insert(row).select("*").single();
  if (error) return { ok: false as const, message: `Could not save this record: ${error.message}` };
  revalidatePath(config.path);
  return { ok: true as const, record: data };
}

export async function updateResearchRecord(key: RegistryKey, id: string, input: InputRecord) {
  const config = TABLES[key];
  if (!config || !id) return { ok: false as const, message: "Unsupported registry or missing record ID." };
  const context = await getWorkspaceContext();
  if ("error" in context) return { ok: false as const, message: context.error };
  const active = await getActiveProgrammeId(context);
  if (!active.ok) return { ok: false as const, message: active.message };
  if (key !== "programmes") {
    const { data: current, error: currentError } = await context.supabase.from(config.table as never)
      .select("id,programme_id").eq("id", id).eq("organisation_id", context.organisationId).maybeSingle();
    if (currentError || !current) return { ok: false as const, message: "Record not found or access denied." };
    const currentProgramme = (current as { programme_id?: string | null }).programme_id ?? null;
    if (!active.programmeId || currentProgramme !== active.programmeId)
      return { ok: false as const, message: "Switch to the programme that owns this record before editing it." };
    if (typeof input.programmeId === "string" && input.programmeId !== currentProgramme)
      return { ok: false as const, message: "Research records cannot be moved between programmes through this editor." };
  }
  const patch = toDatabase(key, input);
  const { data, error } = await context.supabase.from(config.table as never)
    .update(patch as never).eq("id", id).eq("organisation_id", context.organisationId).select("*").maybeSingle();
  if (error) return { ok: false as const, message: "Could not update this record." };
  if (!data) return { ok: false as const, message: "Record not found or access denied." };
  revalidatePath(config.path);
  return { ok: true as const, record: data };
}

const DELETE_DEPENDENCIES: Partial<Record<RegistryKey, { table: string; column: string }[]>> = {
  programmes: [
    { table: "stage_gate_decisions", column: "programme_id" },
    { table: "research_project_record_links", column: "programme_record_id" },
    { table: "targets", column: "programme_id" }, { table: "compounds", column: "programme_id" },
    { table: "experiments", column: "programme_id" }, { table: "disease_investigations", column: "programme_id" },
    { table: "biological_records", column: "programme_id" }, { table: "evidence_sources", column: "programme_id" },
    { table: "vaccine_research_records", column: "programme_id" }, { table: "diagnostic_research_records", column: "programme_id" },
    { table: "immunoinformatics_analyses", column: "programme_id" }, { table: "compound_libraries", column: "programme_id" },
    { table: "candidate_assessments", column: "programme_id" }, { table: "screening_jobs", column: "programme_id" },
    { table: "scientific_candidates", column: "programme_id" }, { table: "scientific_engine_jobs", column: "programme_id" },
    { table: "research_projects", column: "programme_id" }, { table: "research_protocol_records", column: "programme_id" },
    { table: "dose_response_curves", column: "programme_id" }, { table: "evidence_relationships", column: "programme_id" },
    { table: "programme_governance_charters", column: "programme_id" }, { table: "programme_milestones", column: "programme_id" },
    { table: "programme_reviews", column: "programme_id" }, { table: "research_artifacts", column: "programme_id" },
    { table: "research_artifact_links", column: "programme_id" }, { table: "research_files", column: "programme_id" },
    { table: "assay_results", column: "programme_id" },
  ],
  targets: [
    { table: "biological_records", column: "target_id" },
    { table: "research_project_record_links", column: "target_id" },
    { table: "diagnostic_research_records", column: "target_record_id" },
    { table: "assay_results", column: "target_id" }, { table: "experiments", column: "target_id" },
    { table: "screening_jobs", column: "target_id" }, { table: "dose_response_curves", column: "target_id" },
    { table: "target_evidence", column: "target_id" },
  ],
  compounds: [
    { table: "compound_library_members", column: "compound_id" },
    { table: "compound_library_version_members", column: "compound_id" },
    { table: "candidate_assessments", column: "compound_id" },
    { table: "assay_results", column: "compound_id" }, { table: "experiments", column: "compound_id" },
    { table: "research_project_record_links", column: "compound_id" },
    { table: "compound_evidence", column: "compound_id" }, { table: "screening_results", column: "compound_id" },
    { table: "dose_response_curves", column: "compound_id" }, { table: "molecular_analyses", column: "compound_id" },
  ],
  experiments: [
    { table: "assay_results", column: "experiment_id" },
    { table: "research_project_record_links", column: "experiment_id" },
    { table: "dose_response_curves", column: "experiment_id" },
  ],
  screenJobs: [
    { table: "screening_results", column: "screening_job_id" },
    { table: "research_project_record_links", column: "screening_job_id" },
  ],
  candidateAssessments: [{ table: "research_project_record_links", column: "candidate_assessment_id" }],
  evidence: [
    { table: "research_project_record_links", column: "evidence_source_id" },
    { table: "compound_evidence", column: "evidence_source_id" },
    { table: "target_evidence", column: "evidence_source_id" },
  ],
};

const DELETE_REVALIDATION_PATHS = [
  "/programmes", "/disease-intelligence", "/targets", "/biological-intelligence",
  "/compounds", "/compound-libraries", "/experiments", "/assay-results",
  "/candidate-dossier", "/decisions", "/research-governance", "/research-reporting",
  "/vaccine-research", "/diagnostic-research", "/immunoinformatics", "/screening",
  "/library", "/dose-response", "/assay-analysis", "/evidence-relationships",
];

export async function deleteResearchRecord(key: RegistryKey, id: string) {
  const config = TABLES[key];
  if (!config || !id) return { ok: false as const, message: "Unsupported registry or missing record ID." };
  const context = await getWorkspaceContext();
  if ("error" in context) return { ok: false as const, message: context.error };

  if (key === "programmes") {
    const { data, error } = await (context.supabase as any).rpc("delete_research_programme_cascade", {
      p_programme_id: id,
    });
    if (error) {
      const message = String(error.message ?? "");
      return { ok: false as const, message: message.includes("protected NOVA-26")
        ? "The NOVA-26 demonstration programme is protected and cannot be deleted."
        : message.includes("Only a workspace owner")
          ? "Only a workspace owner or administrator can delete a programme."
          : message.includes("not found")
            ? "Programme not found in this workspace."
            : "The programme and its linked records could not be deleted. " + message };
    }
    const result = data as { ok?: boolean; storage_objects?: { bucket: string; path: string }[] } | null;
    if (!result?.ok) return { ok: false as const, message: "The database did not confirm programme deletion." };

    const grouped = new Map<string, Set<string>>();
    for (const object of result.storage_objects ?? []) {
      if (!object?.bucket || !object?.path) continue;
      if (!grouped.has(object.bucket)) grouped.set(object.bucket, new Set());
      grouped.get(object.bucket)!.add(object.path);
    }
    const failedObjects: { bucket: string; path: string; error: string }[] = [];
    for (const [bucket, paths] of grouped) {
      const items = [...paths];
      for (let offset = 0; offset < items.length; offset += 1000) {
        const chunk = items.slice(offset, offset + 1000);
        const { error: storageError } = await context.supabase.storage.from(bucket).remove(chunk);
        if (storageError) for (const path of chunk) failedObjects.push({ bucket, path, error: storageError.message });
      }
    }
    let queued = 0;
    if (failedObjects.length) {
      const { data: queuedCount, error: queueError } = await (context.supabase as any).rpc("record_programme_storage_cleanup_failures", {
        p_organisation_id: context.organisationId, p_programme_id: id, p_items: failedObjects,
      });
      if (!queueError) queued = Number(queuedCount ?? 0);
    }
    await retryPendingProgrammeStorageCleanup(context);
    for (const path of DELETE_REVALIDATION_PATHS) revalidatePath(path);
    revalidatePath("/programmes");
    return {
      ok: true as const,
      message: failedObjects.length
        ? queued === failedObjects.length
          ? "Programme and database records deleted. Failed storage removals are tracked and will be retried when the research registry is next opened."
          : "Programme and database records deleted, but storage cleanup could not be fully queued. Administrator review is required."
        : "Programme, linked research records, and their stored files were permanently deleted.",
    };
  }

  // Other record types retain their dependency checks until their own explicit
  // cascade rules are defined. Programme deletion is handled transactionally above.
  for (const dependency of DELETE_DEPENDENCIES[key] ?? []) {
    const { count, error } = await context.supabase.from(dependency.table)
      .select("id", { count: "exact", head: true })
      .eq(dependency.column, id)
      .eq("organisation_id", context.organisationId);
    if (error) return { ok: false as const, message: "Could not verify linked research evidence. No records were deleted." };
    if ((count ?? 0) > 0) return { ok: false as const, message: "This record has linked research records. Delete the owning programme to remove its complete research dataset." };
  }
  const { data, error } = await context.supabase.from(config.table as never)
    .delete().eq("id", id).eq("organisation_id", context.organisationId).select("id").maybeSingle();
  if (error) return { ok: false as const, message: "Deletion failed: " + String((error as {message?:string}).message ?? "database error") };
  if (!data) return { ok: false as const, message: "Record not found or access denied." };
  for (const path of DELETE_REVALIDATION_PATHS) revalidatePath(path);
  return { ok: true as const, message: "Record deleted." };
}


export async function attachTargetPrimaryCitation(input: {
  targetId: string;
  title: string;
  authors?: string | null;
  journal?: string | null;
  publicationYear?: number | null;
  doi?: string | null;
  pmid?: string | null;
  sourceUrl?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const context = await getWorkspaceContext();
  if ("error" in context) return { ok: false as const, message: context.error };
  if (!input.targetId || !input.title?.trim() || (!input.doi?.trim() && !input.pmid?.trim()))
    return { ok: false as const, message: "A target, citation title and DOI or PMID are required." };
  const { data: target, error: targetError } = await context.supabase.from("targets")
    .select("id").eq("id", input.targetId).eq("organisation_id", context.organisationId).maybeSingle();
  if (targetError || !target) return { ok: false as const, message: "Target not found in this research organisation." };
  const { data, error } = await (context.supabase as any).rpc("attach_target_primary_citation", {
    p_target_id: input.targetId,
    p_title: input.title.trim(),
    p_authors: input.authors ?? null,
    p_journal: input.journal ?? null,
    p_publication_year: input.publicationYear ?? null,
    p_doi: input.doi ?? null,
    p_pmid: input.pmid ?? null,
    p_source_url: input.sourceUrl ?? null,
    p_metadata: input.metadata ?? {},
  });
  if (error) return { ok: false as const, message: "Target and sequence were saved, but the primary citation could not be linked. Retry citation attachment: " + error.message };
  revalidatePath("/targets");
  revalidatePath("/biological-intelligence");
  return { ok: true as const, literatureSourceId: data as string };
}
