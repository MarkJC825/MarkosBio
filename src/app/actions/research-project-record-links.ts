"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

const RECORDS = {
  programme: { table: "programmes", fk: "programme_record_id", label: "name", versionType: "programmes" },
  disease_investigation: { table: "disease_investigations", fk: "disease_investigation_id", label: "name", versionType: "disease_investigations" },
  target: { table: "targets", fk: "target_id", label: "preferred_name", versionType: "targets" },
  compound: { table: "compounds", fk: "compound_id", label: "preferred_name", versionType: "compounds" },
  evidence_source: { table: "evidence_sources", fk: "evidence_source_id", label: "title", versionType: "evidence_sources" },
  biological_record: { table: "biological_records", fk: "biological_record_id", label: "label", versionType: "biological_records" },
  pathogen_variant: { table: "pathogen_variants", fk: "pathogen_variant_id", label: "variant_identifier", versionType: "pathogen_variants" },
  vaccine_record: { table: "vaccine_research_records", fk: "vaccine_record_id", label: "antigen_name", versionType: "vaccine_research_records" },
  immunoinformatics_analysis: { table: "immunoinformatics_analyses", fk: "immunoinformatics_analysis_id", label: "analysis_type", versionType: "immunoinformatics_analyses" },
  diagnostic_record: { table: "diagnostic_research_records", fk: "diagnostic_record_id", label: "biomarker_name", versionType: "diagnostic_research_records" },
  experiment: { table: "experiments", fk: "experiment_id", label: "name", versionType: "experiments" },
  assay_result: { table: "assay_results", fk: "assay_result_id", label: "endpoint", versionType: "assay_results" },
  screening_job: { table: "screening_jobs", fk: "screening_job_id", label: "name", versionType: "screening_jobs" },
  screening_result: { table: "screening_results", fk: "screening_result_id", label: "score_name", versionType: "screening_results" },
  candidate_assessment: { table: "candidate_assessments", fk: "candidate_assessment_id", label: "assessment_stage", versionType: "candidate_assessments" },
  scientific_candidate: { table: "scientific_candidates", fk: "scientific_candidate_id", label: "label", versionType: "scientific_candidates" },
  scientific_engine_job: { table: "scientific_engine_jobs", fk: "scientific_engine_job_id", label: "engine_key", versionType: "scientific_engine_jobs" },
  research_artifact: { table: "research_artifacts", fk: "research_artifact_id", label: "label", versionType: "research_artifacts" },
  research_file: { table: "research_files", fk: "research_file_id", label: "original_filename", versionType: "research_files" },
  molecular_analysis: { table: "molecular_analyses", fk: "molecular_analysis_id", label: "inchikey", versionType: "molecular_analyses" },
} as const;

type RecordType = keyof typeof RECORDS;
type LinkInput = {
  projectId: string;
  recordType: RecordType;
  recordId: string;
  workflowStepId?: string;
  recordVersionId?: string;
  relationship?: "associated_with" | "input_to" | "output_of" | "supports" | "contradicts" | "derived_from" | "measured_in" | "tests" | "reviewed_in" | "supersedes";
  rationale?: string;
  label?: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WRITE_ROLES = ["owner", "admin", "principal_investigator", "researcher"];

async function context() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Authentication required." as const };
  const { data, error } = await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id", user.id);
  const memberships = (data ?? []) as unknown as { organisation_id: string; role: string }[];
  if (error || !memberships.length) return { error: "No accessible research workspace." as const };
  if (memberships.length !== 1) return { error: "Select one active research workspace before continuing." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id, role: memberships[0].role };
}

export async function listResearchProjectRecordLinks(projectId: string) {
  if (!uuid.test(projectId)) return { ok: false as const, message: "Invalid research project." };
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const linkTable = c.supabase.from("research_project_record_links" as never) as unknown as { select: (columns: string) => { eq: (column: string, value: string) => { eq: (column: string, value: string) => { order: (column: string, options: { ascending: boolean }) => Promise<{ data: unknown[] | null; error: unknown }> } } } };
  const { data, error } = await linkTable.select("*")
    .eq("organisation_id", c.organisationId).eq("project_id", projectId).order("created_at", { ascending: false });
  if (error) return { ok: false as const, message: "Could not load linked scientific records." };
  return { ok: true as const, records: data ?? [] };
}

export async function listResearchProjectRecordLinkEvents(projectId: string) {
  if (!uuid.test(projectId)) return { ok: false as const, message: "Invalid research project." };
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const table = c.supabase.from("research_project_record_link_events" as never) as unknown as {
    select: (columns: string) => { eq: (column: string, value: string) => { eq: (column: string, value: string) => { order: (column: string, options: { ascending: boolean }) => { limit: (count: number) => Promise<{ data: unknown[] | null; error: unknown }> } } } }
  };
  const { data, error } = await table.select("*").eq("organisation_id", c.organisationId)
    .eq("project_id", projectId).order("occurred_at", { ascending: false }).limit(100);
  if (error) return { ok: false as const, message: "Could not load project record history." };
  return { ok: true as const, events: data ?? [] };
}

export async function linkResearchProjectRecord(input: LinkInput) {
  if (!input || !uuid.test(input.projectId) || !uuid.test(input.recordId) ||
      !Object.prototype.hasOwnProperty.call(RECORDS, input.recordType)) {
    return { ok: false as const, message: "Choose a valid project and scientific record." };
  }
  if (input.workflowStepId && !uuid.test(input.workflowStepId)) return { ok: false as const, message: "Invalid workflow step." };
  if (input.recordVersionId && !uuid.test(input.recordVersionId)) return { ok: false as const, message: "Invalid record version." };
  if (input.label && input.label.trim().length > 240) return { ok: false as const, message: "Record label cannot exceed 240 characters." };
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  if (!WRITE_ROLES.includes(c.role)) return { ok: false as const, message: "Your workspace role cannot link project records." };

  const { data: project, error: projectError } = await c.supabase.from("research_projects").select("id,programme_id")
    .eq("id", input.projectId).eq("organisation_id", c.organisationId).maybeSingle();
  if (projectError || !project) return { ok: false as const, message: "Research project not found in this organisation." };

  let label = input.label?.trim() || "";
  if (!label) {
    const config = RECORDS[input.recordType];
    const table = c.supabase.from(config.table as never) as any;
    const { data, error } = await table.select("id,organisation_id," + config.label)
      .eq("id", input.recordId).eq("organisation_id", c.organisationId).maybeSingle();
    if (error || !data) return { ok: false as const, message: "Scientific record not found in this organisation." };
    label = String(data[config.label] ?? input.recordType).slice(0, 240);
  } else {
    const config = RECORDS[input.recordType];
    const table = c.supabase.from(config.table as never) as any;
    const { data, error } = await table.select("id").eq("id", input.recordId).eq("organisation_id", c.organisationId).maybeSingle();
    if (error || !data) return { ok: false as const, message: "Scientific record not found in this organisation." };
  }

  if (input.workflowStepId) {
    const db = c.supabase as any;
    const { data: step, error } = await db.from("scientific_workflow_steps")
      .select("id,workflow_instance_id,scientific_workflow_instances!inner(project_id)")
      .eq("id", input.workflowStepId).eq("organisation_id", c.organisationId).maybeSingle();
    const linkedProject = step?.scientific_workflow_instances?.project_id;
    if (error || !step || linkedProject !== input.projectId) return { ok: false as const, message: "Workflow step must belong to this research project." };
  }

  if (input.recordVersionId) {
    const config = RECORDS[input.recordType];
    const versionQuery = c.supabase.from("record_versions" as never) as unknown as {
      select: (columns: string) => { eq: (column: string, value: string) => { eq: (column: string, value: string) => { maybeSingle: () => Promise<{ data: { entity_type: string; entity_id: string } | null; error: unknown }> } } }
    };
    const { data: version, error } = await versionQuery.select("id,entity_type,entity_id")
      .eq("id", input.recordVersionId).eq("organisation_id", c.organisationId).maybeSingle();
    if (error || !version || version.entity_type !== config.versionType || version.entity_id !== input.recordId) {
      return { ok: false as const, message: "The selected immutable version must belong to this exact scientific record." };
    }
  }

  const config = RECORDS[input.recordType];
  const row: Record<string, unknown> = {
    organisation_id: c.organisationId, project_id: input.projectId,
    workflow_step_id: input.workflowStepId || null, record_type: input.recordType,
    record_id: input.recordId, record_label: label,
    record_version_id: input.recordVersionId || null,
    relationship: input.relationship || "associated_with",
    rationale: input.rationale?.trim() || null, linked_by: c.user.id,
    [config.fk]: input.recordId,
  };
  const linkTable = (c.supabase as any).from("research_project_record_links");
  const { data, error } = await linkTable.insert(row).select("*").single();
  if (error) return { ok: false as const, message: error.code === "23505" ? "This record is already linked to the selected project." : "Could not link this scientific record. Verify the record and workflow context." };
  revalidatePath("/research-projects");
  revalidatePath("/research-reporting");
  return { ok: true as const, record: data };
}

export async function unlinkResearchProjectRecord(linkId: string) {
  if (!uuid.test(linkId)) return { ok: false as const, message: "Invalid project record link." };
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  if (!["owner", "admin", "principal_investigator"].includes(c.role)) return { ok: false as const, message: "Only workspace leads can remove project record links." };
  const linkTable = c.supabase.from("research_project_record_links" as never) as unknown as { delete: () => { eq: (column: string, value: string) => { eq: (column: string, value: string) => { select: (columns: string) => { maybeSingle: () => Promise<{ data: { id: string } | null; error: unknown }> } } } } };
  const { data, error } = await linkTable.delete()
    .eq("id", linkId).eq("organisation_id", c.organisationId).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Project record link not found or removal not permitted." };
  revalidatePath("/research-projects");
  revalidatePath("/research-reporting");
  return { ok: true as const };
}
