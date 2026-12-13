"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { validateWorkflowDefinition } from "@/lib/workflows/engine.mjs";

type ProjectInput = {
  title: string;
  objective: string;
  researchQuestion?: string;
  programmeId?: string;
  diseaseInvestigationId?: string;
  domainKey?: "human_disease" | "infectious_disease" | "other_biological";
  populationContext?: string;
  biologicalContext?: string;
  genotypeScope?: string;
};
type FactInput = {
  workflowInstanceId: string;
  factKey: string;
  value: boolean;
  rationale: string;
  evidenceRefs?: Array<Record<string, unknown>>;
};
type StepTransitionInput = {
  workflowInstanceId: string;
  stepId: string;
  status: "in_progress" | "queued" | "running" | "review_required" | "completed" | "failed" | "waived";
  rationale?: string;
  outputLabel?: string;
  outputUrl?: string;
};

async function getContext() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in before using research projects and scientific workflows." as const };

  const { data, error } = await supabase.from("organisation_memberships")
    .select("organisation_id").eq("user_id", user.id);
  if (error) return { error: "Could not resolve your research workspace." as const };
  const memberships = (data ?? []) as unknown as { organisation_id: string }[];
  if (!memberships.length) return { error: "No research workspace is linked to this account. Complete workspace onboarding first." as const };
  if (memberships.length !== 1) return { error: "This account belongs to multiple workspaces. Select an active workspace before continuing." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const factKeyPattern = /^[a-z][a-z0-9_.-]{1,127}$/;

export async function listResearchWorkspace() {
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;

  const [projects, templates, programmes, investigations] = await Promise.all([
    db.from("research_projects").select("*").eq("organisation_id", c.organisationId).order("updated_at", { ascending: false }),
    db.from("scientific_workflow_templates").select("id,workflow_key,version,discipline,title,objective,description,definition,definition_sha256,status,published_at").eq("status", "published").order("discipline").order("title"),
    db.from("programmes").select("id,name").eq("organisation_id", c.organisationId).order("name"),
    db.from("disease_investigations").select("id,name,disease").eq("organisation_id", c.organisationId).order("name"),
  ]);

  const failed = [projects, templates, programmes, investigations].find(result => result.error);
  if (failed) return { ok: false as const, message: "Could not load the research project workspace from Supabase." };
  return {
    ok: true as const,
    projects: projects.data ?? [],
    templates: templates.data ?? [],
    programmes: programmes.data ?? [],
    investigations: investigations.data ?? [],
  };
}

export async function getProjectWorkflowDetails(projectId: string) {
  if (!uuidPattern.test(projectId)) return { ok: false as const, message: "Invalid research project identifier." };
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;

  const { data: project, error: projectError } = await db.from("research_projects")
    .select("*").eq("id", projectId).eq("organisation_id", c.organisationId).maybeSingle();
  if (projectError || !project) return { ok: false as const, message: "Research project not found in your organisation." };

  const { data: workflows, error: workflowError } = await db.from("scientific_workflow_instances")
    .select("*").eq("project_id", projectId).eq("organisation_id", c.organisationId)
    .order("started_at", { ascending: false });
  if (workflowError) return { ok: false as const, message: "Could not load the project's workflow instances." };

  const instances = workflows ?? [];
  if (!instances.length) return { ok: true as const, project, workflows: [], steps: [], facts: [], events: [] };
  const instanceIds = instances.map((item: { id: string }) => item.id);

  const [steps, facts, events] = await Promise.all([
    db.from("scientific_workflow_steps").select("*").eq("organisation_id", c.organisationId)
      .in("workflow_instance_id", instanceIds).order("created_at", { ascending: true }),
    db.from("scientific_workflow_facts").select("*").eq("organisation_id", c.organisationId)
      .in("workflow_instance_id", instanceIds).order("fact_key", { ascending: true }),
    db.from("scientific_workflow_events").select("*").eq("organisation_id", c.organisationId)
      .in("workflow_instance_id", instanceIds).order("occurred_at", { ascending: false }).limit(150),
  ]);
  const failed = [steps, facts, events].find(result => result.error);
  if (failed) return { ok: false as const, message: "Could not load workflow steps, facts or event history." };
  return { ok: true as const, project, workflows: instances, steps: steps.data ?? [], facts: facts.data ?? [], events: events.data ?? [] };
}

export async function createResearchProject(input: ProjectInput) {
  if (!input.title?.trim() || input.title.trim().length < 2 || input.title.trim().length > 240) {
    return { ok: false as const, message: "Project title must contain 2–240 characters." };
  }
  if (!input.objective?.trim() || input.objective.trim().length < 2 || input.objective.trim().length > 1200) {
    return { ok: false as const, message: "Research objective must contain 2–1,200 characters." };
  }
  if (input.programmeId && !uuidPattern.test(input.programmeId)) return { ok: false as const, message: "Invalid programme identifier." };
  if (input.diseaseInvestigationId && !uuidPattern.test(input.diseaseInvestigationId)) return { ok: false as const, message: "Invalid disease investigation identifier." };

  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data, error } = await db.from("research_projects").insert({
    organisation_id: c.organisationId,
    created_by: c.user.id,
    title: input.title.trim(),
    objective: input.objective.trim(),
    research_question: input.researchQuestion?.trim() || null,
    programme_id: input.programmeId || null,
    disease_investigation_id: input.diseaseInvestigationId || null,
    status: "active",
    metadata: {
      research_domain: input.domainKey || "other_biological",
      population_context: input.populationContext?.trim() || null,
      biological_context: input.biologicalContext?.trim() || null,
      genotype_scope: input.genotypeScope?.trim() || null,
    },
  }).select("*").single();
  if (error) return { ok: false as const, message: "Could not create the research project. Check your organisation role and linked records." };
  revalidatePath("/research-projects");
  return { ok: true as const, project: data };
}

export async function initialiseScdResearchPortfolio(programmeId: string) {
  if (!uuidPattern.test(programmeId)) return { ok: false as const, message: "Select a valid Sickle Cell Disease programme first." };
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data: programme, error: programmeError } = await db.from("programmes")
    .select("id,name,disease_area").eq("id", programmeId).eq("organisation_id", c.organisationId).maybeSingle();
  if (programmeError || !programme) return { ok: false as const, message: "The selected programme was not found in your research workspace." };
  if (!/sickle cell/i.test(String(programme.name) + " " + String(programme.disease_area ?? ""))) {
    return { ok: false as const, message: "This portfolio template is specifically for a Sickle Cell Disease programme." };
  }
  const portfolioKey = "scd_initial_portfolio_v1";
  const { data: existing, error: existingError } = await db.from("research_projects")
    .select("id,metadata").eq("organisation_id", c.organisationId).eq("programme_id", programmeId)
    .contains("metadata", { portfolio_key: portfolioKey });
  if (existingError) return { ok: false as const, message: "Could not check the existing SCD portfolio. No projects were created." };
  const existingKeys = new Set((existing ?? []).map((row: any) => row.metadata?.portfolio_project_key).filter(Boolean));
  const definitions = [
    { key:"renal_complications", title:"SCD renal complications and kidney disease trajectory", question:"Which early renal abnormalities and clinical or biological factors are associated with progression to sickle cell nephropathy?", objective:"Map evidence on glomerular and tubular dysfunction, albuminuria, acute kidney injury and chronic kidney disease across SCD genotypes and populations.", context:"Inherited haemoglobinopathy; renal medullary hypoxia, haemolysis, endothelial injury and hyperfiltration are candidate mechanisms." },
    { key:"cerebrovascular_neurological", title:"Cerebrovascular and neurological complications in SCD", question:"What biological, clinical and contextual factors explain overt stroke, silent cerebral infarction and neurocognitive outcomes in SCD?", objective:"Characterise cerebrovascular risk, neurological outcomes, screening evidence and unresolved prevention or care gaps.", context:"Cerebral vasculopathy, anaemia, haemolysis, oxygen delivery and vascular injury." },
    { key:"cardiopulmonary_multiorgan", title:"Cardiopulmonary and multisystem complications in SCD", question:"What evidence links SCD pathophysiology to cardiopulmonary, retinal, hepatic and other vascular or tissue complications?", objective:"Build an organ-specific evidence map that distinguishes established associations from uncertain mechanisms and outcome measures.", context:"Pulmonary vascular disease, cardiac adaptation, retinal vasculopathy and hepatic injury." },
    { key:"haemolysis_endothelium", title:"Haemolysis, endothelial dysfunction and vascular injury in SCD", question:"How do haemolysis-related products and endothelial activation contribute to vascular dysfunction and organ injury in SCD?", objective:"Evaluate evidence for free haemoglobin, nitric oxide bioavailability, adhesion, endothelial activation and microvascular injury.", context:"Haemolysis, nitric oxide scavenging, vascular adhesion and endothelial biology." },
    { key:"hbs_polymerisation_red_cells", title:"HbS polymerisation and red-cell pathobiology", question:"How do HbS polymerisation kinetics and red-cell changes influence sickling, rheology and clinical disease severity?", objective:"Integrate evidence on oxygen-dependent polymerisation, red-cell deformability, membrane changes, hydration and sickling kinetics.", context:"Haemoglobin S polymerisation, red-cell rheology and membrane biology." },
    { key:"inflammation_immunothrombosis", title:"Inflammation, immunothrombosis and immune interactions in SCD", question:"How do inflammatory, coagulation, platelet and immune pathways interact in SCD and modify clinical outcomes?", objective:"Map mechanistic and clinical evidence while separating causal findings, associations and unresolved hypotheses.", context:"Chronic inflammation, platelet activation, coagulation, innate and adaptive immune interactions." },
    { key:"genetic_modifiers_heterogeneity", title:"Genetic modifiers and clinical heterogeneity in SCD", question:"How do genotype, HbF, alpha-thalassaemia and other genetic or contextual modifiers influence SCD phenotype and outcomes?", objective:"Assess genotype-stratified evidence and the reproducibility of genetic and non-genetic modifiers across diverse populations.", context:"HbSS, HbSC, HbS/beta-zero-thalassaemia, HbS/beta-plus-thalassaemia and other documented genotypes; avoid assuming equivalence." },
    { key:"vaso_occlusive_pain", title:"Vaso-occlusive crises and pain biology in SCD", question:"Which biological, neurological, psychosocial and care-related factors contribute to acute and chronic pain burden in SCD?", objective:"Synthesize evidence on vaso-occlusion, nociception, pain recurrence, chronic pain and variation in pain experience.", context:"Microvascular obstruction, nociceptive and neuropathic mechanisms, inflammation and individual pain trajectories." },
    { key:"biomarker_therapeutic_prioritisation", title:"SCD biomarker and therapeutic opportunity prioritisation", question:"Which biomarkers and intervention opportunities have the strongest convergent evidence, feasibility and relevance for further validation?", objective:"Integrate findings across the portfolio to prioritise evidence-backed biomarkers and therapeutic hypotheses without equating prediction with validation.", context:"Cross-project synthesis; evidence provenance, clinical relevance, feasibility, safety and validation gaps." }
  ];
  const missing = definitions.filter(item => !existingKeys.has(item.key));
  if (!missing.length) return { ok: true as const, created: 0, existing: definitions.length, message: "The complete nine-project SCD portfolio is already present. No duplicates were created." };
  const rows = missing.map(item => ({
    organisation_id: c.organisationId, created_by: c.user.id, title: item.title,
    objective: item.objective, research_question: item.question, programme_id: programmeId,
    status: "active",
    metadata: { research_domain:"human_disease", portfolio_key:portfolioKey, portfolio_project_key:item.key, population_context:"Africa-centred, multi-population evidence synthesis; Uganda and East Africa are important contexts, not proxies for all African populations.", biological_context:item.context, genotype_scope:"Record HbSS, HbSC, HbS/beta-zero-thalassaemia, HbS/beta-plus-thalassaemia and other/unknown separately; stratify where evidence permits." }
  }));
  const { data: inserted, error: insertError } = await db.from("research_projects").insert(rows).select("id,title");
  if (insertError || (inserted ?? []).length !== rows.length) return { ok: false as const, message: "The SCD portfolio could not be fully created. Reload the workspace before retrying; existing portfolio entries are checked to prevent routine duplicates." };
  revalidatePath("/research-projects");
  revalidatePath("/programmes");
  return { ok: true as const, created: inserted.length, existing: existingKeys.size, message: "SCD research portfolio initialised. Nine linked investigations are now available as projects." };
}

export async function startScientificWorkflow(projectId: string, templateId: string) {
  if (!uuidPattern.test(projectId) || !uuidPattern.test(templateId)) {
    return { ok: false as const, message: "Invalid project or workflow template identifier." };
  }
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;

  const [projectResult, templateResult] = await Promise.all([
    db.from("research_projects").select("id,organisation_id").eq("id", projectId)
      .eq("organisation_id", c.organisationId).maybeSingle(),
    db.from("scientific_workflow_templates").select("*").eq("id", templateId)
      .eq("status", "published").maybeSingle(),
  ]);
  if (projectResult.error || !projectResult.data) return { ok: false as const, message: "Research project not found in your organisation." };
  if (templateResult.error || !templateResult.data) return { ok: false as const, message: "Published workflow template not found." };

  const template = templateResult.data;
  const validation = validateWorkflowDefinition(template.definition);
  if (!validation.valid) return { ok: false as const, message: "This workflow template failed structural validation and cannot be started." };

  const { data, error } = await db.from("scientific_workflow_instances").insert({
    organisation_id: c.organisationId,
    project_id: projectId,
    template_id: template.id,
    template_key: template.workflow_key,
    template_version: template.version,
    definition_snapshot: template.definition,
    started_by: c.user.id,
    metadata: {},
  }).select("id").single();
  if (error || !data) return { ok: false as const, message: "Could not start the workflow. Its template, project ownership or organisation permissions may be invalid." };

  const { data: createdSteps, error: stepError } = await db.from("scientific_workflow_steps")
    .select("id").eq("organisation_id", c.organisationId).eq("workflow_instance_id", data.id);
  if (stepError || (createdSteps ?? []).length !== template.definition.steps.length) {
    return { ok: false as const, message: "The workflow instance was created, but its step-set verification did not match the published template. Do not start a duplicate; reload the project and inspect its workflow." };
  }
  revalidatePath("/research-projects");
  return { ok: true as const, workflowInstanceId: data.id };
}

export async function recordScientificWorkflowFact(input: FactInput) {
  if (!uuidPattern.test(input.workflowInstanceId) || !factKeyPattern.test(input.factKey)) {
    return { ok: false as const, message: "Invalid workflow instance or fact key." };
  }
  if (typeof input.value !== "boolean" || !input.rationale?.trim() || input.rationale.trim().length < 3 || input.rationale.trim().length > 2000) {
    return { ok: false as const, message: "Record an explicit Yes/No finding and a rationale of 3–2,000 characters." };
  }
  const evidenceRefs = input.evidenceRefs ?? [];
  if (!Array.isArray(evidenceRefs) || evidenceRefs.length > 10 || evidenceRefs.some(ref => !ref || typeof ref !== "object")) {
    return { ok: false as const, message: "Evidence references must be a list of up to 10 structured references." };
  }
  if (evidenceRefs.some(ref => ref.type === "external_url" && (typeof ref.url !== "string" || !/^https?:\/\//i.test(ref.url)))) {
    return { ok: false as const, message: "External evidence references must use HTTP or HTTPS URLs." };
  }

  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data: instance } = await db.from("scientific_workflow_instances").select("id")
    .eq("id", input.workflowInstanceId).eq("organisation_id", c.organisationId).maybeSingle();
  if (!instance) return { ok: false as const, message: "Workflow instance not found in your organisation." };

  const { error } = await db.from("scientific_workflow_facts").upsert({
    organisation_id: c.organisationId,
    workflow_instance_id: input.workflowInstanceId,
    fact_key: input.factKey,
    value: input.value,
    rationale: input.rationale.trim(),
    evidence_refs: evidenceRefs,
    recorded_by: c.user.id,
  }, { onConflict: "workflow_instance_id,fact_key" });
  if (error) return { ok: false as const, message: "Could not save this workflow fact. Check your organisation role and the fact format." };
  revalidatePath("/research-projects");
  return { ok: true as const };
}

export async function transitionScientificWorkflowStep(input: StepTransitionInput) {
  if (!uuidPattern.test(input.workflowInstanceId) || !uuidPattern.test(input.stepId)) {
    return { ok: false as const, message: "Invalid workflow instance or step identifier." };
  }
  if (input.status === "completed" && !input.outputLabel?.trim()) {
    return { ok: false as const, message: "A completed step must include a traceable output description." };
  }
  if (input.status === "failed" && (input.rationale?.trim().length ?? 0) < 8) {
    return { ok: false as const, message: "Record at least 8 characters explaining why the step failed." };
  }
  if (input.status === "waived" && (input.rationale?.trim().length ?? 0) < 8) {
    return { ok: false as const, message: "A waiver requires a documented rationale of at least 8 characters." };
  }
  if (input.outputUrl && !/^https?:\/\//i.test(input.outputUrl.trim())) {
    return { ok: false as const, message: "Output URL must use HTTP or HTTPS." };
  }

  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data: step, error: stepError } = await db.from("scientific_workflow_steps").select("*")
    .eq("id", input.stepId).eq("workflow_instance_id", input.workflowInstanceId)
    .eq("organisation_id", c.organisationId).maybeSingle();
  if (stepError || !step) return { ok: false as const, message: "Workflow step not found in your organisation." };

  const update: Record<string, unknown> = {
    status: input.status,
    waiver_rationale: input.status === "waived" ? input.rationale?.trim() : null,
    failure_rationale: input.status === "failed" ? input.rationale?.trim() : null,
  };
  if (input.status === "completed") {
    const ref: Record<string, unknown> = { type: "workflow_note", label: input.outputLabel!.trim() };
    if (input.outputUrl?.trim()) ref.url = input.outputUrl.trim();
    update.output_refs = [...((step.output_refs as Record<string, unknown>[]) ?? []), ref];
  }

  const { data, error } = await db.from("scientific_workflow_steps").update(update)
    .eq("id", input.stepId).eq("workflow_instance_id", input.workflowInstanceId)
    .eq("organisation_id", c.organisationId).select("*").maybeSingle();
  if (error || !data) return { ok: false as const, message: error?.message || "The workflow transition was not accepted. Check its prerequisites, current state and your organisation role." };
  revalidatePath("/research-projects");
  return { ok: true as const, step: data };
}
