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
    fields: { programmeId: "programme_id", name: "preferred_name", gene: "gene_symbol", organism: "organism", taxonId: "taxon_id", uniprot: "uniprot_accession", targetClass: "target_class", proteinSequence: "protein_sequence", sequenceChecksum: "sequence_checksum", diseaseInvestigationId: "disease_investigation_id", structureAccession: "structure_accession", structureSource: "structure_source", structureVersion: "structure_version", rationale: "biological_rationale", evidenceStatus: "validation_status" },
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
    fields: { programmeId: "programme_id", name: "name", type: "experiment_type", protocolId: "protocol_record_id", protocol: "protocol_name", system: "biological_system", controls: "controls", conditions: "conditions", replicates: "replicate_design", status: "status", result: "result_summary", limitations: "limitations", date: "performed_on" },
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
    if (["controls", "conditions", "replicates", "parameters", "evidenceSummary"].includes(source)) {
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
  const { data, error } = await context.supabase
    .from(config.table as never)
    .select("*")
    .eq("organisation_id", context.organisationId)
    .order("created_at", { ascending: false });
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

  // Fail closed if downstream records cannot be checked. This avoids orphaning
  // evidence when a table is hidden by RLS or temporarily unavailable.
  for (const dependency of DELETE_DEPENDENCIES[key] ?? []) {
    const { count, error } = await context.supabase.from(dependency.table)
      .select("id", { count: "exact", head: true })
      .eq(dependency.column, id)
      .eq("organisation_id", context.organisationId);
    if (error) return { ok: false as const, message: "Could not verify linked research evidence. No records were deleted; try again or ask a workspace administrator to review access." };
    if ((count ?? 0) > 0) {
      const detail = key === "programmes"
        ? "This programme has linked records or stage-gate decisions. Reassign or resolve them before deleting the programme."
        : key === "compounds"
        ? "This compound is used by assay results, candidate assessments, screening results or a library. Resolve those dependencies first; frozen library evidence is preserved."
        : key === "targets"
        ? "This target has linked biological evidence, experiments, screening or diagnostic records. Resolve those dependencies before deleting it."
        : key === "experiments"
        ? "This experiment has assay observations or project links. Remove or reassign those records before deleting the experiment."
        : "This record is referenced by downstream research evidence or a project link. Resolve those dependencies before deleting it.";
      return { ok: false as const, message: detail };
    }
  }

  const { data, error } = await context.supabase.from(config.table as never)
    .delete().eq("id", id).eq("organisation_id", context.organisationId)
    .select("id").maybeSingle();
  if (error) {
    const message = String((error as { message?: string }).message ?? "").toLowerCase();
    if (message.includes("foreign key") || message.includes("violates") || message.includes("constraint")) {
      return { ok: false as const, message: "This record is still referenced by downstream evidence or an approved stage-gate decision. Resolve those dependencies before deleting it." };
    }
    return { ok: false as const, message: "Deletion was blocked by workspace permissions or a linked research record. No changes were made." };
  }
  if (!data) return { ok: false as const, message: "Record not found or your workspace does not permit deleting it." };
  for (const path of DELETE_REVALIDATION_PATHS) revalidatePath(path);
  return { ok: true as const };
}
