"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const SCENARIO_KEY = "nova26-phase5-demo-v1";
const SOURCE_NAME = "MARKOS BIO Phase 5 synthetic demonstration";
const SOURCE_VERSION = "phase5-demo-v1";

type Context = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  user: { id: string };
  organisationId: string;
};

async function context(): Promise<Context | { error: string }> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in before opening the Phase 5 research programme." };
  const { data, error } = await supabase.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  const memberships = (data ?? []) as unknown as { organisation_id: string; role: string }[];
  if (error || !memberships.length) return { error: "A MARKOS BIO research workspace is required." };
  if (memberships.length !== 1) return { error: "Select one active research workspace before continuing." };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}

function table(ctx: Context, name: string) {
  return ctx.supabase.from(name as never) as unknown as any;
}

async function ensureRelationship(ctx: Context, row: Record<string, unknown>) {
  const q = table(ctx, "evidence_relationships");
  const { data: existing, error: findError } = await q.select("id")
    .eq("organisation_id", ctx.organisationId)
    .eq("source_type", row.source_type).eq("source_id", row.source_id)
    .eq("target_type", row.target_type).eq("target_id", row.target_id)
    .eq("relationship", row.relationship).maybeSingle();
  if (findError) throw new Error("Could not check the Phase 5 evidence graph.");
  if (existing) return existing;
  const { data, error } = await q.insert({
    ...row, organisation_id: ctx.organisationId, created_by: ctx.user.id
  }).select("*").single();
  if (error) throw new Error("Could not connect the Phase 5 evidence records.");
  return data;
}

export async function initializePhaseFiveDemo() {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  try {
    const programmes = table(c, "programmes");
    let { data: programme, error: programmeError } = await programmes.select("*")
      .eq("organisation_id", c.organisationId).eq("scenario_key", SCENARIO_KEY).maybeSingle();
    if (programmeError) throw new Error("Could not load the NOVA-26 research programme.");
    if (!programme) {
      const created = await programmes.insert({
        organisation_id: c.organisationId, created_by: c.user.id, owner_id: c.user.id,
        scenario_key: SCENARIO_KEY,
        name: "NOVA-26 synthetic outbreak research demonstration",
        disease_area: "Synthetic respiratory disease scenario",
        research_question: "Demonstrate traceable disease-to-biology-to-computational-research workflows using synthetic inputs.",
        scientific_rationale: "A controlled, fictional scenario for verifying programme persistence, external tool provenance, evidence relationships, audit and governance integration.",
        discovery_stage: "discovery", status: "active"
      }).select("*").single();
      if (created.error) {
        const retry = await programmes.select("*").eq("organisation_id", c.organisationId)
          .eq("scenario_key", SCENARIO_KEY).maybeSingle();
        if (retry.error || !retry.data) throw new Error("Could not create or recover the NOVA-26 programme.");
        programme = retry.data;
      } else programme = created.data;
    }

    const investigations = table(c, "disease_investigations");
    let { data: investigation, error: investigationError } = await investigations.select("*")
      .eq("organisation_id", c.organisationId).eq("scenario_key", SCENARIO_KEY).maybeSingle();
    if (investigationError) throw new Error("Could not load the NOVA-26 disease investigation.");
    if (!investigation) {
      const created = await investigations.insert({
        organisation_id: c.organisationId, created_by: c.user.id,
        programme_id: programme.id, scenario_key: SCENARIO_KEY,
        name: "NOVA-26 hypothetical respiratory outbreak (SIMULATED)",
        disease: "NOVA-26 respiratory syndrome (fictional scenario)",
        pathogen: "NOVA-26 (fictional; no real-world organism)",
        pathogen_type: "virus",
        geographic_scope: "Illustrative multi-district setting; not a real geographic event",
        population: "Synthetic example population; no patient records",
        research_question: "Demonstrate traceable disease-to-biology-to-countermeasure research workflows using synthetic inputs.",
        evidence_summary: "Entire scenario is synthetic training/demo data. Case counts, admissions, sequences and antigen are fabricated for interface demonstration.",
        source_references: "No external epidemiological source. Synthetic demonstration dataset, version phase5-demo-v1.",
        confidence: "unassessed", priority: "elevated", status: "proposed"
      }).select("*").single();
      if (created.error) {
        const retry = await investigations.select("*").eq("organisation_id", c.organisationId)
          .eq("scenario_key", SCENARIO_KEY).maybeSingle();
        if (retry.error || !retry.data) throw new Error("Could not create or recover the NOVA-26 investigation.");
        investigation = retry.data;
      } else investigation = created.data;
    }

    if (investigation.programme_id !== programme.id) {
      const { error: programmeLinkError } = await investigations.update({ programme_id: programme.id })
        .eq("id", investigation.id).eq("organisation_id", c.organisationId);
      if (programmeLinkError) throw new Error("Could not attach the investigation to its research programme.");
    }

    const biological = table(c, "biological_records");
    const { data: oldRecords, error: oldRecordsError } = await biological.select("id,programme_id,disease_investigation_id")
      .eq("organisation_id", c.organisationId).eq("source_name", SOURCE_NAME).eq("source_version", SOURCE_VERSION);
    if (oldRecordsError) throw new Error("Could not recover earlier synthetic biological records.");
    for (const record of oldRecords ?? []) {
      if (record.programme_id !== programme.id || record.disease_investigation_id !== investigation.id) {
        const { error } = await biological.update({
          programme_id: programme.id, disease_investigation_id: investigation.id
        }).eq("id", record.id).eq("organisation_id", c.organisationId);
        if (error) throw new Error("Could not link an existing synthetic sequence to the programme.");
      }
      await ensureRelationship(c, {
        programme_id: programme.id,
        source_type: "disease_investigation", source_id: investigation.id,
        target_type: "biological_record", target_id: record.id,
        relationship: "context_for", confidence: "unassessed",
        rationale: "Synthetic sequence record registered as biological input for the NOVA-26 investigation.",
        source_reference: SOURCE_VERSION
      });
    }

    const charters = table(c, "programme_governance_charters");
    const { data: charter, error: charterReadError } = await charters.select("id")
      .eq("organisation_id", c.organisationId).eq("programme_id", programme.id).maybeSingle();
    if (charterReadError) throw new Error("Could not load programme governance.");
    if (!charter) {
      const { error: charterSaveError } = await charters.upsert({
        organisation_id: c.organisationId, programme_id: programme.id,
        programme_lead_id: c.user.id, created_by: c.user.id,
        review_cadence_days: 90,
        charter: "Synthetic demonstration programme. All scenario epidemiology and biological inputs are fictional. Computational outputs must retain source provenance and must not be represented as biological or clinical validation.",
        success_criteria: "Persistent linked investigation and sequence records; reproducible external tool provenance; explicit evidence relationships; reviewable audit and version history.",
        gate_criteria: "No stage advancement without independent review of pinned record versions and documented evidence."
      }, { onConflict: "programme_id" });
      if (charterSaveError) throw new Error("Could not initialise the programme governance charter.");
    }

    const milestones = table(c, "programme_milestones");
    const { data: existingMilestone, error: milestoneReadError } = await milestones.select("id")
      .eq("organisation_id", c.organisationId).eq("programme_id", programme.id)
      .eq("title", "Complete Phase 5 persistence acceptance test").maybeSingle();
    if (milestoneReadError) throw new Error("Could not load the Phase 5 programme milestone.");
    if (!existingMilestone) {
      const { error } = await milestones.insert({
        organisation_id: c.organisationId, programme_id: programme.id,
        title: "Complete Phase 5 persistence acceptance test",
        description: "Researcher acceptance test: sign out, sign back in, reopen the NOVA-26 programme and confirm investigation, biological records, IEDB job history, evidence relationships, audit/version history and reporting remain available.",
        owner_id: c.user.id, status: "planned", created_by: c.user.id
      });
      if (error) throw new Error("Could not create the Phase 5 acceptance-test milestone.");
    }

    await ensureRelationship(c, {
      programme_id: programme.id, source_type: "programme", source_id: programme.id,
      target_type: "disease_investigation", target_id: investigation.id,
      relationship: "context_for", confidence: "unassessed",
      rationale: "The fictional NOVA-26 investigation is the disease-context record for this synthetic research programme.",
      source_reference: "phase5-demo-v1"
    });

    revalidatePath("/outbreak-demo");
    revalidatePath("/programmes");
    revalidatePath("/disease-intelligence");
    revalidatePath("/research-governance");
    revalidatePath("/research-reporting");
    return {
      ok: true as const,
      programme: { id: programme.id, name: programme.name },
      investigation: { id: investigation.id, name: investigation.name },
      linkedBiologicalRecords: oldRecords?.length ?? 0
    };
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "Phase 5 programme initialisation failed." };
  }
}

export async function linkPhaseFiveBiologicalRecord(input: { biologicalRecordId: string; programmeId: string; investigationId: string }) {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const biological = table(c, "biological_records");
  const { data: current, error: readError } = await biological.select("id,programme_id,disease_investigation_id")
    .eq("id", input.biologicalRecordId).eq("organisation_id", c.organisationId).maybeSingle();
  if (readError || !current) return { ok: false as const, message: "Could not find the sequence in this research workspace." };
  if (current.programme_id !== input.programmeId || current.disease_investigation_id !== input.investigationId) {
    const { data, error } = await biological.update({
      programme_id: input.programmeId, disease_investigation_id: input.investigationId
    }).eq("id", input.biologicalRecordId).eq("organisation_id", c.organisationId).select("id").maybeSingle();
    if (error || !data) return { ok: false as const, message: "Could not link the sequence to the NOVA-26 programme and investigation." };
  }
  try {
    await ensureRelationship(c, {
      programme_id: input.programmeId,
      source_type: "disease_investigation", source_id: input.investigationId,
      target_type: "biological_record", target_id: input.biologicalRecordId,
      relationship: "context_for", confidence: "unassessed",
      rationale: "Synthetic sequence record registered as biological input for the NOVA-26 investigation.",
      source_reference: SOURCE_VERSION
    });
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "Could not create sequence evidence relationship." };
  }
  revalidatePath("/biological-intelligence");
  revalidatePath("/research-reporting");
  return { ok: true as const };
}

export async function persistPhaseFiveIedbSubmission(input: {
  programmeId: string; investigationId: string; biologicalRecordId: string;
  analysisType: "mhc_i_binding" | "mhc_ii_binding"; toolName: string; toolVersion: string;
  pipelineId: string; resultId: string; alleles: string; inputSequenceSha256: string;
  toolParameters: Record<string, unknown>; submittedPayload: Record<string, unknown>;
}) {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const biological = table(c, "biological_records");
  const { data: sequence, error: sequenceError } = await biological.select("id,sha256,programme_id,disease_investigation_id")
    .eq("id", input.biologicalRecordId).eq("organisation_id", c.organisationId).maybeSingle();
  if (sequenceError || !sequence || sequence.sha256 !== input.inputSequenceSha256 ||
      sequence.programme_id !== input.programmeId || sequence.disease_investigation_id !== input.investigationId) {
    return { ok: false as const, message: "The IEDB input sequence is not linked to the selected NOVA-26 programme and investigation." };
  }
  const analyses = table(c, "immunoinformatics_analyses");
  const { data: existing, error: existingError } = await analyses.select("id")
    .eq("organisation_id", c.organisationId).eq("external_result_id", input.resultId).maybeSingle();
  if (existingError) return { ok: false as const, message: "Could not check for an existing IEDB job record." };
  if (existing) return { ok: true as const, analysisId: existing.id };
  const { data, error } = await analyses.insert({
    organisation_id: c.organisationId, created_by: c.user.id,
    programme_id: input.programmeId, disease_investigation_id: input.investigationId,
    biological_record_id: input.biologicalRecordId, analysis_type: input.analysisType,
    tool_name: input.toolName, tool_version: input.toolVersion, hla_allele: input.alleles,
    prediction_result: {}, submission_payload: input.submittedPayload, external_pipeline_id: input.pipelineId,
    external_result_id: input.resultId, tool_parameters: input.toolParameters,
    result_status: "submitted", review_status: "not_reviewed",
    input_sequence_sha256: input.inputSequenceSha256,
    source_references: "IEDB Next-Generation Tools API; pipeline " + input.pipelineId + "; result " + input.resultId,
    limitations: "Submitted against a synthetic demonstration sequence. Pending status is not a prediction result, biological finding or evidence of immunogenicity."
  }).select("id").single();
  if (error || !data) return { ok: false as const, message: "IEDB accepted the external job, but MARKOS BIO could not persist its job record. The external result ID is " + input.resultId };
  try {
    await ensureRelationship(c, {
      programme_id: input.programmeId,
      source_type: "biological_record", source_id: input.biologicalRecordId,
      target_type: "immunoinformatics_analysis", target_id: data.id,
      relationship: "derived_from", confidence: "unassessed",
      rationale: "IEDB MHC prediction job uses this exact sequence fingerprint and recorded parameters.",
      source_reference: "IEDB result " + input.resultId
    });
    await ensureRelationship(c, {
      programme_id: input.programmeId,
      source_type: "disease_investigation", source_id: input.investigationId,
      target_type: "immunoinformatics_analysis", target_id: data.id,
      relationship: "context_for", confidence: "unassessed",
      rationale: "The computational job is contextualised within the fictional NOVA-26 investigation.",
      source_reference: "phase5-demo-v1"
    });
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "The IEDB job was saved but evidence links could not be completed." };
  }
  revalidatePath("/immunoinformatics");
  revalidatePath("/evidence-relationships");
  revalidatePath("/research-reporting");
  return { ok: true as const, analysisId: data.id };
}

export async function updatePhaseFiveIedbResult(input: { resultId: string; status: string; payload: Record<string, unknown> }) {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const rawStatus = input.status.toLowerCase();
  const status = rawStatus === "pending" ? "submitted" :
    ["submitted", "running", "done", "error"].includes(rawStatus) ? rawStatus : "running";
  const analyses = table(c, "immunoinformatics_analyses");
  const { data, error } = await analyses.update({
    result_status: status, prediction_result: input.payload,
    result_retrieved_at: new Date().toISOString()
  }).eq("organisation_id", c.organisationId).eq("external_result_id", input.resultId)
    .select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Could not update the persisted IEDB job. Its external result ID is " + input.resultId };
  revalidatePath("/immunoinformatics");
  revalidatePath("/research-reporting");
  return { ok: true as const, analysisId: data.id };
}

export async function reviewPhaseFiveIedbResult(input: { resultId: string; decision: "reviewed" | "rejected" }) {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const analyses = table(c, "immunoinformatics_analyses");
  const { data: record, error: readError } = await analyses.select("id,result_status,prediction_result")
    .eq("organisation_id", c.organisationId).eq("external_result_id", input.resultId).maybeSingle();
  if (readError || !record) return { ok: false as const, message: "The persisted IEDB job could not be found." };
  if (input.decision === "reviewed") {
    const results = (record.prediction_result as { data?: { results?: { type?: string; table_data?: unknown[] }[] } })?.data?.results ?? [];
    const hasPredictions = results.some(t => t.type === "peptide_table" && Array.isArray(t.table_data) && t.table_data.length > 0);
    if (record.result_status !== "done" || !hasPredictions) {
      return { ok: false as const, message: "This job has no completed peptide prediction table and cannot be marked reviewed." };
    }
  }
  const { data, error } = await analyses.update({
    review_status: input.decision, reviewed_by: c.user.id, reviewed_at: new Date().toISOString()
  }).eq("id", record.id).eq("organisation_id", c.organisationId).select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Could not save the IEDB review decision." };
  revalidatePath("/immunoinformatics");
  revalidatePath("/research-reporting");
  return { ok: true as const, analysisId: data.id };
}

export async function loadPhaseFiveDemoState() {
  const c = await context();
  if ("error" in c) return { ok: false as const, message: c.error };
  const programmes = table(c, "programmes");
  const { data: programme, error: programmeError } = await programmes.select("id,name")
    .eq("organisation_id", c.organisationId).eq("scenario_key", SCENARIO_KEY).maybeSingle();
  if (programmeError) return { ok: false as const, message: "Could not restore the NOVA-26 programme." };
  if (!programme) return { ok: true as const, initialized: false as const };
  const investigations = table(c, "disease_investigations");
  const { data: investigation, error: investigationError } = await investigations.select("id,name")
    .eq("organisation_id", c.organisationId).eq("scenario_key", SCENARIO_KEY).maybeSingle();
  if (investigationError) return { ok: false as const, message: "Could not restore the NOVA-26 investigation." };
  const biological = table(c, "biological_records");
  const { data: sequences, error: sequenceError } = await biological.select("id,label,sha256,created_at")
    .eq("organisation_id", c.organisationId).eq("programme_id", programme.id)
    .eq("record_type", "protein_sequence").order("created_at", { ascending: false });
  if (sequenceError) return { ok: false as const, message: "Could not restore linked protein records." };
  const analyses = table(c, "immunoinformatics_analyses");
  const { data: jobs, error: jobsError } = await analyses.select("id,external_result_id,external_pipeline_id,tool_name,tool_version,analysis_type,hla_allele,tool_parameters,input_sequence_sha256,result_status,review_status,prediction_result,submission_payload,biological_record_id,created_at")
    .eq("organisation_id", c.organisationId).eq("programme_id", programme.id)
    .order("created_at", { ascending: false });
  if (jobsError) return { ok: false as const, message: "Could not restore persisted IEDB jobs." };
  return {
    ok: true as const, initialized: true as const,
    programme, investigation: investigation ?? null,
    sequences: sequences ?? [], jobs: jobs ?? []
  };
}
