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
  evidenceRefs?: RetrievedEvidence[];
  evidenceRetrievedAt?: string;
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


export type RetrievedEvidence = {
  source: "Europe PMC";
  sourceId: string;
  title: string;
  authors: string;
  year: string;
  doi: string | null;
  pmid: string | null;
  abstract: string;
  url: string;
};

export async function retrieveResearchEvidence(input: { description: string; programmeId?: string }) {
  const description = input.description?.trim();
  if (!description || description.length < 12 || description.length > 4000) {
    return { ok: false as const, message: "Describe the scientific problem in 12–4,000 characters." };
  }
  if (input.programmeId && !uuidPattern.test(input.programmeId)) {
    return { ok: false as const, message: "Invalid programme identifier." };
  }
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  if (input.programmeId) {
    const { data, error } = await db.from("programmes").select("id,name")
      .eq("id", input.programmeId).eq("organisation_id", c.organisationId).maybeSingle();
    if (error || !data) return { ok: false as const, message: "The selected programme could not be verified in this workspace." };
  }

  // Keep the full researcher brief for the project record, but construct a concise
  // discovery query so a long narrative does not become an over-restrictive AND search.
  const stopWords = new Set("about above after again against all also among and any are been before between both but can could did does during each few for from further had has have having how into its itself may more most not only other our out over same should some such than that the their them then there these they this those through under until very was were what when where which while who will with within without would your study studies research disease diseases patient patients human humans using use based results result methods method objective analysis evidence investigate investigate the role".split(" "));
  const queryTerms = [...new Set((description.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]{2,}/gu) ?? [])
    .filter(term => !stopWords.has(term) && !/^\d+$/.test(term)))].slice(0, 16);
  if (queryTerms.length < 2) return { ok: false as const, message: "Add a little more scientific detail so the literature search has at least two meaningful concepts." };
  const queryText = queryTerms.map(term => `TITLE_ABS:${term}`).join(" OR ");
  const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
  url.searchParams.set("query", `(${queryText})`);
  url.searchParams.set("format", "json");
  url.searchParams.set("pageSize", "10");
  url.searchParams.set("resultType", "core");
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(45000), cache: "no-store" });
    if (!response.ok) return { ok: false as const, message: `Europe PMC evidence retrieval returned HTTP ${response.status}. No project was created.` };
    const payload = await response.json();
    const results = Array.isArray(payload?.resultList?.result) ? payload.resultList.result : [];
    const evidence: RetrievedEvidence[] = results.map((item: any) => {
      const sourceId = String(item.id ?? "");
      const source = String(item.source ?? "MED");
      const pmid = item.pmid ? String(item.pmid) : null;
      const doi = item.doi ? String(item.doi) : null;
      return {
        source: "Europe PMC",
        sourceId: `${source}:${sourceId}`,
        title: String(item.title ?? "Untitled record"),
        authors: String(item.authorString ?? ""),
        year: String(item.firstPublicationDate ?? item.pubYear ?? ""),
        doi,
        pmid,
        abstract: String(item.abstractText ?? "").replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim().slice(0, 1800),
        url: doi ? `https://doi.org/${encodeURIComponent(doi)}` : pmid ? `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/` : `https://europepmc.org/article/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}`,
      };
    }).filter((item: RetrievedEvidence) => item.title && item.sourceId);
    const stopWords = new Set("about above after again against all also among and any are been before between both but can could did does during each few for from further had has have having how into its itself may more most not only other our out over same should some such than that the their them then there these they this those through under until very was were what when where which while who will with within without would your study studies research disease diseases patient patients patients human humans using use based results result methods method objective analysis evidence".split(" "));
    const documentTerms = evidence.map(item => {
      const words = (item.title + " " + item.abstract).toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? [];
      return new Set(words.filter(word => !stopWords.has(word) && !/^\d+$/.test(word)));
    });
    const termDocuments = new Map<string, number[]>();
    for (let index = 0; index < documentTerms.length; index++) {
      for (const term of documentTerms[index]) {
        const matches = termDocuments.get(term) ?? [];
        matches.push(index);
        termDocuments.set(term, matches);
      }
    }
    const evidenceThemes = [...termDocuments.entries()]
      .filter(([, indexes]) => indexes.length >= 2)
      .map(([term, indexes]) => ({
        theme: term,
        supportCount: indexes.length,
        supportingEvidence: indexes.slice(0, 5).map(index => ({
          sourceId: evidence[index].sourceId,
          title: evidence[index].title,
          url: evidence[index].url,
          year: evidence[index].year,
        })),
        direction: `Assess the role of ${term} in the stated research problem, then verify the underlying biological mechanism and relevance to the intended population.`,
        evidenceBasis: "This theme recurs in multiple retrieved article titles or abstracts. Recurrence is a discovery signal, not proof of causality, therapeutic value or consensus.",
      }))
      .sort((a, b) => b.supportCount - a.supportCount || a.theme.localeCompare(b.theme))
      .slice(0, 5);
    return {
      ok: true as const,
      query: queryText,
      retrievedAt: new Date().toISOString(),
      source: "Europe PMC",
      totalHits: Number(payload?.hitCount ?? evidence.length),
      evidence,
      evidenceThemes,
      message: evidence.length ? "" : "No matching records were returned. Broaden or rephrase the research description; no project was created.",
    };
  } catch (error) {
    return { ok: false as const, message: error instanceof Error && error.name === "TimeoutError" ? "Europe PMC did not respond within 45 seconds. No project was created. Please retry; your research brief has been retained." : "Europe PMC could not be reached. No project was created." };
  }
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
  const evidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs.slice(0, 30).filter(ref => ref?.source === "Europe PMC" && typeof ref.sourceId === "string" && ref.sourceId.length <= 80 && typeof ref.title === "string" && ref.title.length <= 2000 && typeof ref.url === "string" && /^https:\/\/(?:doi\.org|pubmed\.ncbi\.nlm\.nih\.gov|europepmc\.org)\//i.test(ref.url)) : [];
  if (!evidenceRefs.length) return { ok: false as const, message: "At least one valid Europe PMC source record is required before project approval." };
  if (!input.evidenceRetrievedAt || !Number.isFinite(Date.parse(input.evidenceRetrievedAt))) return { ok: false as const, message: "The evidence retrieval timestamp is missing or invalid. Retrieve the evidence again." };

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
      evidence_sources: evidenceRefs,
      evidence_retrieved_at: input.evidenceRetrievedAt,
    },
  }).select("*").single();
  if (error) return { ok: false as const, message: "Could not create the research project. Check your organisation role and linked records." };
  revalidatePath("/research-projects");
  return { ok: true as const, project: data };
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
