"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ScientificEngineKey =
  | "iedb_mhc" | "iedb_bcell" | "iedb_processing" | "iedb_mhcnp" | "alphafold_retrieval" | "protein_structure_prediction"
  | "autodock_vina" | "ligand_preparation" | "molecular_dynamics"
  | "epitope_assessment" | "population_coverage" | "other";

const ENGINE_KEYS: ScientificEngineKey[] = [
  "iedb_mhc", "iedb_bcell", "iedb_processing", "iedb_mhcnp", "alphafold_retrieval", "protein_structure_prediction",
  "autodock_vina", "ligand_preparation", "molecular_dynamics",
  "epitope_assessment", "population_coverage", "other"
];
const WRITE_ROLES = ["owner", "admin", "principal_investigator", "researcher"];

async function workspace() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in to access scientific jobs." as const };
  const { data, error } = await supabase.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (error || !data?.length) return { error: "An authorised research workspace is required." as const };
  if (data.length !== 1) return { error: "Select one active research workspace before continuing." as const };
  const membership = data[0] as { organisation_id: string; role: string };
  return { supabase, user, organisationId: membership.organisation_id, role: membership.role };
}

export async function createScientificEngineJob(input: {
  engineKey: ScientificEngineKey;
  programmeId?: string;
  inputSnapshot: Record<string, unknown>;
  parameters?: Record<string, unknown>;
  idempotencyKey?: string;
  projectId?: string;
  workflowStepId?: string;
}) {
  if (!input || !ENGINE_KEYS.includes(input.engineKey)) {
    return { ok: false as const, message: "Choose a supported scientific engine type." };
  }
  if (!input.inputSnapshot || typeof input.inputSnapshot !== "object" || Array.isArray(input.inputSnapshot)) {
    return { ok: false as const, message: "Job input must be a JSON object." };
  }
  const encoded = JSON.stringify(input.inputSnapshot);
  if (new TextEncoder().encode(encoded).byteLength > 512 * 1024) {
    return { ok: false as const, message: "Job input exceeds the 512 KB metadata limit. Store large inputs as private research artefacts and reference their IDs." };
  }
  if (input.parameters && (typeof input.parameters !== "object" || Array.isArray(input.parameters))) {
    return { ok: false as const, message: "Job parameters must be a JSON object." };
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (input.projectId && !uuid.test(input.projectId)) return { ok: false as const, message: "Invalid research project ID." };
  if (input.workflowStepId && !uuid.test(input.workflowStepId)) return { ok: false as const, message: "Invalid workflow step ID." };
  if (input.workflowStepId && !input.projectId) return { ok: false as const, message: "A workflow step must be attached through its research project." };
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error };
  if (!WRITE_ROLES.includes(context.role)) {
    return { ok: false as const, message: "Your workspace role cannot submit scientific jobs." };
  }

  let projectId = input.projectId || null;
  if (projectId) {
    const db = context.supabase as any;
    const { data: project, error } = await db.from("research_projects").select("id,programme_id")
      .eq("id", projectId).eq("organisation_id", context.organisationId).maybeSingle();
    if (error || !project) return { ok: false as const, message: "Research project not found in this organisation." };
    if (input.programmeId && project.programme_id && project.programme_id !== input.programmeId) {
      return { ok: false as const, message: "The selected project and programme do not match." };
    }
  }
  if (input.workflowStepId) {
    const db = context.supabase as any;
    const { data: step, error } = await db.from("scientific_workflow_steps")
      .select("id,workflow_instance_id,scientific_workflow_instances!inner(project_id)")
      .eq("id", input.workflowStepId).eq("organisation_id", context.organisationId).maybeSingle();
    if (error || !step || step.scientific_workflow_instances?.project_id !== projectId) {
      return { ok: false as const, message: "Workflow step must belong to the selected research project." };
    }
  }

  if (input.workflowStepId) {
    const db = context.supabase as any;
    const { data, error } = await db.rpc("submit_scientific_engine_job_for_workflow", {
      p_organisation_id: context.organisationId,
      p_project_id: projectId,
      p_workflow_step_id: input.workflowStepId,
      p_programme_id: input.programmeId || null,
      p_engine_key: input.engineKey,
      p_input_snapshot: input.inputSnapshot,
      p_parameters: input.parameters ?? {},
      p_idempotency_key: input.idempotencyKey || null,
    });
    if (error || !Array.isArray(data) || !data[0]) {
      const message = typeof error?.message === "string" ? error.message : "";
      if (message.includes("Idempotency key was already used")) {
        return { ok: false as const, message: "This idempotency key was already used with different scientific inputs." };
      }
      if (message.includes("already has an active scientific job")) {
        return { ok: false as const, message: "This workflow step already has an active scientific job. Reuse that job rather than submitting a duplicate." };
      }
      return { ok: false as const, message: "Could not atomically submit and link the scientific job. Check workflow readiness, project ownership and organisation permissions." };
    }
    revalidatePath("/scientific-jobs");
    revalidatePath("/research-projects");
    return { ok: true as const, job: data[0] };
  }

  const row = {
    organisation_id: context.organisationId,
    project_id: projectId,
    workflow_step_id: null,
    programme_id: input.programmeId || null,
    engine_key: input.engineKey,
    status: "queued",
    input_snapshot: input.inputSnapshot,
    parameters: input.parameters ?? {},
    idempotency_key: input.idempotencyKey || null,
    created_by: context.user.id,
    submitted_at: new Date().toISOString()
  };
  const table = context.supabase.from("scientific_engine_jobs" as never) as unknown as {
    insert: (values: Record<string, unknown>) => {
      select: (columns: string) => {
        single: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
      }
    }
  };
  const { data, error } = await table.insert(row).select("*").single();
  if (error) {
    if (error.code === "23505" && input.idempotencyKey) {
      return { ok: false as const, message: "A job with this idempotency key already exists in this workspace." };
    }
    return { ok: false as const, message: "Could not submit the scientific job. Check programme access and job metadata." };
  }
  revalidatePath("/scientific-jobs");
  return { ok: true as const, job: data };
}

export async function listScientificEngineJobs() {
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error, jobs: [] };
  const table = context.supabase.from("scientific_engine_jobs" as never) as unknown as {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        order: (column: string, options: { ascending: boolean }) => {
          limit: (count: number) => Promise<{ data: unknown[] | null; error: unknown }>
        }
      }
    }
  };
  const { data, error } = await table.select("*").eq("organisation_id", context.organisationId)
    .order("created_at", { ascending: false }).limit(100);
  if (error) return { ok: false as const, message: "Could not load scientific jobs.", jobs: [] };
  return { ok: true as const, jobs: data ?? [] };
}

export async function listScientificEngineJobEvents(jobId: string) {
  if (!jobId) return { ok: false as const, message: "A job ID is required.", events: [] };
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error, events: [] };
  const table = context.supabase.from("scientific_engine_job_events" as never) as unknown as {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        order: (column: string, options: { ascending: boolean }) => {
          limit: (count: number) => Promise<{ data: unknown[] | null; error: unknown }>
        }
      }
    }
  };
  const { data, error } = await table.select("*").eq("job_id", jobId)
    .order("occurred_at", { ascending: false }).limit(100);
  if (error) return { ok: false as const, message: "Could not load the job event history.", events: [] };
  return { ok: true as const, events: data ?? [] };
}

export async function cancelScientificEngineJob(jobId: string) {
  if (!jobId) return { ok: false as const, message: "A job ID is required." };
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error };
  if (!WRITE_ROLES.includes(context.role)) return { ok: false as const, message: "Your workspace role cannot cancel jobs." };
  const table = context.supabase.from("scientific_engine_jobs" as never) as unknown as {
    update: (values: Record<string, unknown>) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          in: (column: string, values: string[]) => {
            select: (columns: string) => {
              maybeSingle: () => Promise<{ data: unknown; error: unknown }>
            }
          }
        }
      }
    }
  };
  const { data, error } = await table.update({
    status: "cancelled", completed_at: new Date().toISOString(),
    lease_owner: null, lease_expires_at: null, heartbeat_at: null
  }).eq("id", jobId).eq("organisation_id", context.organisationId)
    .in("status", ["queued", "submitted"]).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Job could not be cancelled. It may already be running or complete." };
  revalidatePath("/scientific-jobs");
  return { ok: true as const };
}


export async function listScientificEngineJobArtifacts(jobId: string) {
  if (!jobId) return { ok: false as const, message: "A job ID is required.", artifacts: [] };
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error, artifacts: [] };
  const table = context.supabase.from("research_artifacts" as never) as unknown as {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          order: (column: string, options: { ascending: boolean }) => {
            limit: (count: number) => Promise<{ data: unknown[] | null; error: unknown }>
          }
        }
      }
    }
  };
  const { data, error } = await table.select("id,label,artifact_type,storage_path,checksum_sha256,mime_type,file_size_bytes,created_at")
    .eq("source_engine_job_id", jobId).eq("organisation_id", context.organisationId)
    .order("created_at", { ascending: false }).limit(100);
  if (error) return { ok: false as const, message: "Could not load job artefacts.", artifacts: [] };
  return { ok: true as const, artifacts: data ?? [] };
}

export async function getScientificArtifactDownloadUrl(artifactId: string) {
  if (!artifactId) return { ok: false as const, message: "An artefact ID is required." };
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error };
  const table = context.supabase.from("research_artifacts" as never) as unknown as {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => Promise<{ data: { storage_path: string | null } | null; error: unknown }>
        }
      }
    }
  };
  const { data, error } = await table.select("storage_path")
    .eq("id", artifactId).eq("organisation_id", context.organisationId).maybeSingle();
  if (error || !data?.storage_path) return { ok: false as const, message: "Artefact not found or not accessible." };
  const { data: signed, error: signedError } = await context.supabase.storage
    .from("scientific-artifacts").createSignedUrl(data.storage_path, 600);
  if (signedError || !signed?.signedUrl) return { ok: false as const, message: "Could not create a secure download link." };
  return { ok: true as const, url: signed.signedUrl };
}

export async function listScientificJobAssociations() {
  const context = await workspace();
  if ("error" in context) return { ok: false as const, message: context.error, programmes: [], projects: [], steps: [] };
  const db = context.supabase as any;
  const [programmes, projects, instances] = await Promise.all([
    db.from("programmes").select("id,name").eq("organisation_id", context.organisationId).order("name"),
    db.from("research_projects").select("id,title,programme_id").eq("organisation_id", context.organisationId).order("title"),
    db.from("scientific_workflow_instances").select("id,project_id,template_key,template_version").eq("organisation_id", context.organisationId),
  ]);
  if (programmes.error || projects.error || instances.error)
    return { ok: false as const, message: "Could not load programme, project and workflow selectors.", programmes: [], projects: [], steps: [] };
  const workflowIds = (instances.data ?? []).map((row: {id:string}) => row.id);
  const stepsResult = workflowIds.length
    ? await db.from("scientific_workflow_steps").select("id,title,step_key,workflow_instance_id,status").eq("organisation_id", context.organisationId).in("workflow_instance_id", workflowIds).order("title")
    : { data: [], error: null };
  if (stepsResult.error) return { ok: false as const, message: "Could not load workflow steps.", programmes: [], projects: [], steps: [] };
  return { ok: true as const, programmes: programmes.data ?? [], projects: projects.data ?? [], workflows: instances.data ?? [], steps: stepsResult.data ?? [] };
}
