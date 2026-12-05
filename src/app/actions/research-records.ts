"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type RegistryKey = "programmes" | "targets" | "compounds" | "evidence" | "experiments" | "screenJobs" | "candidateAssessments";

type InputRecord = Record<string, unknown>;

const TABLES: Record<RegistryKey, { table: string; fields: Record<string, string>; required: string[]; path: string }> = {
  programmes: {
    table: "programmes",
    fields: { name: "name", diseaseArea: "disease_area", question: "research_question", rationale: "scientific_rationale", stage: "discovery_stage", status: "status" },
    required: ["name", "diseaseArea"],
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
    fields: { programmeId: "programme_id", name: "preferred_name", smiles: "submitted_smiles", inchiKey: "inchikey", formula: "molecular_formula", source: "source_type", reference: "source_reference", evidenceStatus: "evidence_class", notes: "notes" },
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
    if (["controls", "conditions", "replicates", "parameters", "evidenceSummary"].includes(source)) {
      output[target] = typeof value === "string" ? { text: value } : value;
    } else if (["knownLiabilities", "unresolvedQuestions"].includes(source)) {
      output[target] = Array.isArray(value) ? value : String(value).split("\n").map(item => item.trim()).filter(Boolean);
    } else if (source === "year" && value !== null) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) output[target] = parsed;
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

export async function deleteResearchRecord(key: RegistryKey, id: string) {
  const config = TABLES[key];
  if (!config || !id) return { ok: false as const, message: "Unsupported registry or missing record ID." };
  const context = await getWorkspaceContext();
  if ("error" in context) return { ok: false as const, message: context.error };
  const { data, error } = await context.supabase.from(config.table as never)
    .delete().eq("id", id).eq("organisation_id", context.organisationId).select("id").maybeSingle();
  if (error) return { ok: false as const, message: "Could not delete this record. Check your workspace role and linked records." };
  if (!data) return { ok: false as const, message: "Record not found or access denied." };
  revalidatePath(config.path);
  return { ok: true as const };
}
