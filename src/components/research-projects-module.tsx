"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, FolderPlus, History, Play, Plus, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-modules";
import { summarizeEvidenceRelevance } from "@/lib/evidence-relevance.mjs";
import { ResearchProjectRecordLinks } from "@/components/research-project-record-links";
import { useActiveWorkspace } from "@/components/active-workspace-context";
import {
  createResearchProject,
  retrieveResearchEvidence,
  getProjectWorkflowDetails,
  listResearchWorkspace,
  recordScientificWorkflowFact,
  startScientificWorkflow,
  transitionScientificWorkflowStep,
} from "@/app/actions/scientific-workflows";

type AnyRow = Record<string, any>;
type RetrievedEvidence = { source: "Europe PMC" | "PubMed"; sourceId: string; title: string; authors: string; year: string; doi: string | null; pmid: string | null; abstract: string; url: string; relevance?: "direct" | "indirect" | "uncertain" | "not_relevant"; relevanceScore?: number; relevanceReasons?: string[]; relevanceMethod?: string; sourceRefs?: Array<{ source: "Europe PMC" | "PubMed"; sourceId: string; url: string }> };
type EvidenceTheme = { theme: string; supportCount: number; supportingEvidence: Array<{ sourceId: string; title: string; url: string; year: string }>; direction: string; evidenceBasis: string };
type WorkspaceData = { projects: AnyRow[]; templates: AnyRow[]; programmes: AnyRow[]; investigations: AnyRow[] };
type DetailData = { project: AnyRow; workflows: AnyRow[]; steps: AnyRow[]; facts: AnyRow[]; events: AnyRow[] };

const statusMeta: Record<string, { label: string; tone: string }> = {
  active: { label: "Active", tone: "blue" },
  blocked: { label: "Blocked", tone: "amber" },
  review_required: { label: "Review required", tone: "violet" },
  completed: { label: "Completed", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  cancelled: { label: "Cancelled", tone: "gray" },
  archived: { label: "Archived", tone: "gray" },
  available: { label: "Ready to start", tone: "blue" },
  in_progress: { label: "In progress", tone: "blue" },
  queued: { label: "Queued", tone: "amber" },
  running: { label: "Running", tone: "blue" },
  not_applicable: { label: "Not applicable", tone: "gray" },
  waived: { label: "Waived", tone: "gray" },
};

function Status({ value }: { value: string }) {
  const meta = statusMeta[value] ?? { label: value.replaceAll("_", " "), tone: "gray" };
  return <span className={`workflow-status workflow-status-${meta.tone}`}>{meta.label}</span>;
}

function formatDate(value?: string) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function FactEditor({ factKey, workflowInstanceId, current, onSaved }: { factKey: string; workflowInstanceId: string; current?: AnyRow; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(current ? String(current.value) : "");
  const [rationale, setRationale] = useState(current?.rationale ?? "");
  const [evidenceUrl, setEvidenceUrl] = useState(current?.evidence_refs?.[0]?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setValue(current ? String(current.value) : "");
    setRationale(current?.rationale ?? "");
    setEvidenceUrl(current?.evidence_refs?.[0]?.url ?? "");
  }, [current?.id, current?.value, current?.rationale]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (value !== "true" && value !== "false") { setMessage("Choose Yes or No."); return; }
    setBusy(true); setMessage("");
    const result = await recordScientificWorkflowFact({
      workflowInstanceId,
      factKey,
      value: value === "true",
      rationale,
      evidenceRefs: evidenceUrl.trim() ? [{ type: "external_url", url: evidenceUrl.trim() }] : [],
    });
    setBusy(false);
    if (!result.ok) { setMessage(result.message ?? "The operation could not be completed."); return; }
    setMessage("Fact saved. Workflow readiness recalculated.");
    await onSaved();
  }

  return <form className="workflow-fact" onSubmit={save}>
    <div className="workflow-fact-key">{factKey}</div>
    <div className="workflow-fact-fields">
      <select aria-label={`Value for ${factKey}`} value={value} onChange={event => setValue(event.target.value)}>
        <option value="">Not established</option>
        <option value="true">Yes / confirmed present</option>
        <option value="false">No / confirmed absent</option>
      </select>
      <input aria-label={`Rationale for ${factKey}`} value={rationale} onChange={event => setRationale(event.target.value)} placeholder="Evidence-based rationale" required minLength={3} maxLength={2000}/>
      <input aria-label={`Evidence URL for ${factKey}`} value={evidenceUrl} onChange={event => setEvidenceUrl(event.target.value)} placeholder="Evidence URL (optional)"/>
      <button className="workspace-secondary" disabled={busy || !value || rationale.trim().length < 3}>{busy ? "Saving…" : current ? "Update fact" : "Record fact"}</button>
    </div>
    {message && <small role="status" className="workflow-inline-message">{message}</small>}
    {current && <small className="workflow-muted">Last recorded {formatDate(current.recorded_at)}</small>}
  </form>;
}

function StepCard({ step, onChanged }: { step: AnyRow; onChanged: () => Promise<void> }) {
  const [outputLabel, setOutputLabel] = useState("");
  const [outputUrl, setOutputUrl] = useState("");
  const [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = ["in_progress", "queued", "running", "review_required"].includes(step.status);

  async function transition(status: "in_progress" | "running" | "review_required" | "completed" | "failed" | "waived") {
    setBusy(true); setMessage("");
    const result = await transitionScientificWorkflowStep({
      workflowInstanceId: step.workflow_instance_id,
      stepId: step.id,
      status,
      rationale,
      outputLabel,
      outputUrl,
    });
    setBusy(false);
    if (!result.ok) { setMessage(result.message ?? "The operation could not be completed."); return; }
    setMessage(status === "completed" ? "Step completed and output recorded." : `Step updated to ${status.replaceAll("_"," ")}.`);
    setRationale(""); setOutputLabel(""); setOutputUrl("");
    await onChanged();
  }

  return <article className="workflow-step">
    <div className="workflow-step-heading">
      <div className="workflow-step-title">
        <span className="workflow-step-type">{step.discipline.replaceAll("_"," ")} · {step.step_type.replaceAll("_"," ")}</span>
        <h3>{step.title}</h3>
      </div>
      <Status value={step.status}/>
    </div>
    <details className="workflow-step-disclosure">
      <summary>View prerequisites, actions and recorded outputs</summary>
      {Array.isArray(step.blocked_reasons) && step.blocked_reasons.length > 0 && <ul className="workflow-blocked-reasons">{step.blocked_reasons.map((reason: string) => <li key={reason}>{reason}</li>)}</ul>}
      {step.status === "blocked" && <p className="workflow-muted">Blocked means one or more prerequisite facts or earlier steps have not been established. It is not a failed result and does not invalidate the research project. Record evidence-based facts in the prerequisite section, then readiness is recalculated.</p>}
      {step.status === "available" && <button className="workspace-primary" disabled={busy} onClick={() => transition("in_progress")}><Play size={14}/> Start step</button>}
    {step.status === "failed" && <button className="workspace-secondary" disabled={busy} onClick={() => transition("in_progress")}><RefreshCw size={14}/> Retry step</button>}
    {step.status === "queued" && <button className="workspace-secondary" disabled={busy} onClick={() => transition("running")}>Mark running</button>}
    {active && step.status !== "queued" && <div className="workflow-step-actions">
      <input value={outputLabel} onChange={event => setOutputLabel(event.target.value)} placeholder="Output description required to complete"/>
      <input value={outputUrl} onChange={event => setOutputUrl(event.target.value)} placeholder="Output URL (optional)"/>
      <button className="workspace-primary" disabled={busy || outputLabel.trim().length < 3} onClick={() => transition("completed")}><CheckCircle2 size={14}/> Complete with output</button>
      {(step.status === "in_progress" || step.status === "running") && <button className="workspace-secondary" disabled={busy} onClick={() => transition("review_required")}>Request review</button>}
      <div className="workflow-failure-row">
        <input value={rationale} onChange={event => setRationale(event.target.value)} placeholder="Failure reason (if this step fails)"/>
        <button className="workspace-secondary" disabled={busy || rationale.trim().length < 8} onClick={() => transition("failed")}><XCircle size={14}/> Mark failed</button>
      </div>
    </div>}
    {(step.status === "blocked" || step.status === "available") && <div className="workflow-waiver-row">
      <input value={rationale} onChange={event => setRationale(event.target.value)} placeholder="PI/admin waiver rationale (8+ characters)"/>
      <button className="workspace-secondary" disabled={busy || rationale.trim().length < 8} onClick={() => transition("waived")}>Waive step</button>
    </div>}
    {Array.isArray(step.output_refs) && step.output_refs.length > 0 && <div className="workflow-refs"><b>Recorded outputs</b>{step.output_refs.map((ref: AnyRow, index: number) => <div key={index}>{ref.label ?? ref.type}{ref.url ? <> · <a href={ref.url} target="_blank" rel="noreferrer">Open reference</a></> : null}</div>)}</div>}
    {message && <small role="status" className="workflow-inline-message">{message}</small>}
    <div className="workflow-step-footer">
      <span>Created {formatDate(step.created_at)}</span>
      {step.completed_at && <span>Completed {formatDate(step.completed_at)}</span>}
      {step.waiver_rationale && <span>Waiver: {step.waiver_rationale}</span>}
      {step.failure_rationale && <span>Failure: {step.failure_rationale}</span>}
    </div>
    </details>
  </article>;
}

function isTemplateApplicable(template: AnyRow, domainKey: string, researchText: string): boolean {
  const descriptor = [template.template_key, template.title, template.discipline, template.description, template.objective].join(" ").toLowerCase();
  const question = researchText.toLowerCase();
  const has = (pattern: RegExp) => pattern.test(descriptor);
  if (domainKey === "human_disease") {
    if (has(/vaccine|immunoinformatics|infectious disease|pathogen|outbreak|viral|bacterial|protozo|helminth|fungal/)) return false;
    // Human-disease evidence review is the default route for clinical,
    // epidemiological and disease-mechanism questions. Target assessment is
    // conditional on an explicit molecular target, sequence or structure aim.
    if (has(/human disease evidence review/)) return true;
    if (has(/biological target assessment|target assessment/) && !/molecular target|protein target|target hypothesis|target discovery|target validation|sequence analysis|protein structure|receptor|binding pocket/.test(question)) return false;
    if (has(/experimental validation|wet lab|laboratory validation/) && !/experiment|experimental|assay|cell culture|in vitro|in vivo|laboratory|validation study/.test(question)) return false;
    if (has(/diagnostic research|diagnostic development/) && !/diagnos|biomarker|screening test|assay development/.test(question)) return false;
  }
  if (domainKey === "infectious_disease") {
    if (has(/human disease evidence review/) && !/clinical|patient|population|epidemiolog/.test(question)) return false;
  }
  return true;
}

function rankWorkflowTemplates(templates: AnyRow[], researchText: string): Array<AnyRow & { matchedTerms: string[]; relevance: number }> {
  const stop = new Set(["about","after","again","also","among","and","are","based","been","before","between","both","but","can","could","does","during","each","for","from","have","into","its","may","more","most","not","only","other","our","over","same","should","some","such","than","that","the","their","them","then","there","these","this","those","through","under","using","with","within","without","your"]);
  const terms = new Set(researchText.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g)?.filter(term => !stop.has(term)) ?? []);
  return templates.map(template => {
    const description = (String(template.title ?? "") + " " + String(template.objective ?? "") + " " + String(template.description ?? "")).toLowerCase();
    const matchedTerms = [...terms].filter(term => description.includes(term));
    return { ...template, matchedTerms, relevance: matchedTerms.length };
  }).sort((a,b) => b.relevance-a.relevance || String((a as AnyRow).title).localeCompare(String((b as AnyRow).title)));
}

export function ResearchProjectsModule() {
  const { activeProgrammeId } = useActiveWorkspace();
  const [requestedProjectId, setRequestedProjectId] = useState("");
  const [requestedWorkflowId, setRequestedWorkflowId] = useState("");
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [details, setDetails] = useState<DetailData | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedWorkflowId, setSelectedWorkflowId] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(true);
  const [investigationBrief, setInvestigationBrief] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [approvedQuestion, setApprovedQuestion] = useState("");
  const [retrievedEvidence, setRetrievedEvidence] = useState<RetrievedEvidence[]>([]);
  const [showAllEvidence, setShowAllEvidence] = useState(false);
  const [retrievalQuery, setRetrievalQuery] = useState("");
  const [retrievalSources, setRetrievalSources] = useState<Array<{ provider: string; retrievedCount: number; totalHits: number; passCount?: number; failedPassCount?: number; error: string }>>([]);
  const [retrievedAt, setRetrievedAt] = useState("");
  const [evidenceThemes, setEvidenceThemes] = useState<EvidenceTheme[]>([]);
  const [retrievalBusy, setRetrievalBusy] = useState(false);
  const [form, setForm] = useState({ title: "", objective: "", researchQuestion: "", programmeId: "", diseaseInvestigationId: "", domainKey: "other_biological" as "human_disease" | "infectious_disease" | "other_biological", populationContext: "", biologicalContext: "", genotypeScope: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadMessage, setLoadMessage] = useState("");

  async function refreshWorkspace(preferredProjectId = requestedProjectId) {
    const result = await listResearchWorkspace();
    if (!result.ok) { setLoadMessage(result.message ?? "Could not load the research workspace."); return; }
    setWorkspace(result);
    setLoadMessage("");
    const visibleProjects = result.projects.filter((project: AnyRow) => project.status !== "archived");
    const requestedProject = visibleProjects.find((project: AnyRow) => project.id === preferredProjectId);
    if (requestedProject) setSelectedProjectId(requestedProject.id);
    else if (!visibleProjects.some((project: AnyRow) => project.id === selectedProjectId)) setSelectedProjectId(visibleProjects[0]?.id ?? "");
  }

  async function refreshDetails(projectId = selectedProjectId) {
    if (!projectId) { setDetails(null); return; }
    const result = await getProjectWorkflowDetails(projectId);
    if (!result.ok) { setNotice(result.message ?? "The operation could not be completed."); return; }
    setDetails(result);
    const requestedWorkflow = result.workflows.find((workflow: AnyRow) => workflow.id === requestedWorkflowId);
    if (requestedWorkflow) setSelectedWorkflowId(requestedWorkflow.id);
    else if (!selectedWorkflowId && result.workflows.length) setSelectedWorkflowId(result.workflows[0].id);
    if (selectedWorkflowId && !result.workflows.some((workflow: AnyRow) => workflow.id === selectedWorkflowId)) {
      setSelectedWorkflowId(result.workflows[0]?.id ?? "");
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get("project") ?? "";
    setRequestedProjectId(projectId);
    setRequestedWorkflowId(params.get("workflow") ?? "");
    void refreshWorkspace(projectId);
  }, []);
  useEffect(() => { if (activeProgrammeId && workspace?.programmes.some(programme => programme.id === activeProgrammeId)) setForm(current => ({ ...current, programmeId: activeProgrammeId })); }, [activeProgrammeId, workspace?.programmes]);
  useEffect(() => { void refreshDetails(selectedProjectId); }, [selectedProjectId]);

  async function createProject(event: FormEvent) {
    event.preventDefault(); setBusy(true); setNotice("");
    if (!retrievedEvidence.length || approvedQuestion.trim().length < 10 || !projectTitle.trim()) { setNotice("Retrieve evidence and review a research question and project title before approval."); setBusy(false); return; }
    const result = await createResearchProject({ ...form, title: projectTitle, objective: investigationBrief, researchQuestion: approvedQuestion, evidenceRefs: retrievedEvidence, evidenceRetrievedAt: retrievedAt });
    if (!result.ok) { setBusy(false); setNotice(result.message ?? "The operation could not be completed."); return; }
    const workflowRecommendations = rankWorkflowTemplates(workspace?.templates ?? [], approvedQuestion + " " + investigationBrief)
      .filter(template => template.relevance >= 2 && isTemplateApplicable(template, form.domainKey, approvedQuestion + " " + investigationBrief))
      .slice(0, 1);
    const workflowStarts = await Promise.all(workflowRecommendations.map(template => startScientificWorkflow(result.project.id, template.id)));
    const startedWorkflows = workflowStarts.filter(item => item.ok);
    const approvedQuestionEvidence = retrievedEvidence.filter(source => source.relevance === "direct" || source.relevance === "indirect").slice(0, 10).map(source => ({ type: "external_url", url: source.url, sourceId: source.sourceId, title: source.title }));
    const approvalFacts = await Promise.all(workflowRecommendations.flatMap((template, index) => {
      const started = workflowStarts[index];
      const firstSteps = Array.isArray(template.definition?.steps) ? template.definition.steps : [];
      const requiresApprovedQuestion = firstSteps.some((step: AnyRow) => Array.isArray(step.requires) && step.requires.includes("research_question.approved"));
      return started.ok && requiresApprovedQuestion ? [recordScientificWorkflowFact({
        workflowInstanceId: started.workflowInstanceId,
        factKey: "research_question.approved",
        value: true,
        rationale: "The researcher reviewed and explicitly approved this research question before the project and workflow were created.",
        evidenceRefs: approvedQuestionEvidence,
      })] : [];
    }));
    setBusy(false);
    setForm({ title: "", objective: "", researchQuestion: "", programmeId: activeProgrammeId, diseaseInvestigationId: "", domainKey: "other_biological", populationContext: "", biologicalContext: "", genotypeScope: "" });
    setShowProjectForm(false); setSelectedProjectId(result.project.id); setRetrievedEvidence([]); setShowAllEvidence(false); setEvidenceThemes([]); setRetrievedAt(""); setInvestigationBrief(""); setApprovedQuestion(""); setProjectTitle("");
    setSelectedWorkflowId(startedWorkflows[0]?.workflowInstanceId ?? "");
    setNotice(`Research project created. Registered ${result.literatureSyncedCount ?? 0} retrieved sources in the shared literature library. Automatically initialized ${startedWorkflows.length} relevant workflow(s); ${approvalFacts.filter(item => item.ok).length} approved-question prerequisite fact(s) recorded.${result.literatureSyncWarning ? " Library warning: " + result.literatureSyncWarning : ""}`);
    await refreshWorkspace();
    await refreshDetails(result.project.id);
  }

  async function startWorkflow(templateId: string) {
    if (!selectedProjectId) return;
    setBusy(true); setNotice("");
    const result = await startScientificWorkflow(selectedProjectId, templateId);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The operation could not be completed."); return; }
    setSelectedWorkflowId(result.workflowInstanceId);
    setNotice("Workflow instantiated from its published template. Steps and start events were persisted.");
    await refreshDetails(selectedProjectId);
  }

  const visibleProjects = workspace?.projects.filter(project => project.status !== "archived") ?? [];
  const selectedProject = visibleProjects.find(project => project.id === selectedProjectId);
  const projectResearchText = String(selectedProject?.objective ?? "") + " " + String(selectedProject?.research_question ?? "");
  const projectDomain = String(selectedProject?.domain_key ?? selectedProject?.metadata?.research_domain ?? selectedProject?.metadata?.domainKey ?? "other_biological");
  const rankedProjectTemplates = useMemo(
    () => rankWorkflowTemplates(workspace?.templates ?? [], projectResearchText)
      .filter(template => template.relevance >= 2 && isTemplateApplicable(template, projectDomain, projectResearchText)),
    [workspace?.templates, projectResearchText, projectDomain]
  );
  const recommendedTemplates = rankedProjectTemplates.slice(0, 1);
  const alternativeTemplates = rankedProjectTemplates.slice(1);
  const activeWorkflow = details?.workflows.find(workflow => workflow.id === selectedWorkflowId);
  const workflowSteps = details?.steps.filter(step => step.workflow_instance_id === selectedWorkflowId) ?? [];
  const workflowFacts = details?.facts.filter(fact => fact.workflow_instance_id === selectedWorkflowId) ?? [];
  const workflowEvents = details?.events.filter(event => event.workflow_instance_id === selectedWorkflowId) ?? [];
  const factMap = useMemo(() => new Map(workflowFacts.map(fact => [fact.fact_key, fact])), [workflowFacts]);
  const requiredFactKeys = useMemo(() => [...new Set(workflowSteps.flatMap(step => [
    ...(step.required_facts ?? []), ...(step.optional_when ? [step.optional_when] : [])
  ]))].sort(), [workflowSteps]);

  return <WorkspaceShell active="Projects" dataMode="supabase">
    <style jsx global>{`
      .workflow-grid{display:grid;grid-template-columns:minmax(230px,300px) minmax(0,1fr);gap:18px;align-items:start}
      .workflow-panel{border:1px solid var(--border,#d8dee8);border-radius:12px;background:var(--panel,#fff);padding:16px;margin-bottom:14px;min-width:0}
      .workflow-panel h2{font-size:16px;margin:0 0 12px}
      .workflow-muted{font-size:11px;opacity:.68}
      .workflow-status{display:inline-flex;border-radius:999px;padding:4px 8px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;white-space:nowrap}
      .workflow-status-blue{background:#e8f1ff;color:#1d4e89}.workflow-status-amber{background:#fff4d6;color:#805b00}.workflow-status-violet{background:#f0eaff;color:#5b3b91}.workflow-status-green{background:#e5f5eb;color:#17663b}.workflow-status-red{background:#fde8e8;color:#9c2929}.workflow-status-gray{background:#edf0f3;color:#58616d}
      .workflow-project{width:100%;text-align:left;border:1px solid var(--border,#d8dee8);border-radius:9px;padding:11px;background:transparent;color:inherit;margin:0 0 8px;cursor:pointer}
      .workflow-project.selected{border-color:var(--accent,#5675a5);background:var(--muted,#f5f7fa)}
      .workflow-project strong{display:block;font-size:13px}.workflow-project small{display:block;font-size:11px;opacity:.68;margin-top:4px}
      .workflow-template{border:1px solid var(--border,#d8dee8);border-radius:9px;padding:12px;margin:8px 0}
      .workflow-template h3{font-size:13px;margin:0 0 5px}.workflow-template p{font-size:11px;line-height:1.5;opacity:.76;margin:0 0 9px}
      .workflow-template-meta{font-size:10px;opacity:.66;margin-bottom:9px;text-transform:uppercase;letter-spacing:.04em}
      .workflow-step{border:1px solid var(--border,#d8dee8);border-radius:10px;padding:13px;margin:9px 0;background:var(--panel,#fff)}
      .workflow-step-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
      .workflow-step-disclosure{margin-top:10px;border-top:1px solid var(--border,#d8dee8);padding-top:8px}
      .workflow-step-disclosure>summary{cursor:pointer;font-size:11px;font-weight:650;color:var(--accent,#7fb9c2)}
      .workflow-step-disclosure[open]>summary{margin-bottom:8px}
      .workflow-pathway-group{margin-top:12px;border:1px solid var(--border,#d8dee8);border-radius:9px;padding:10px}
      .workflow-pathway-group>summary{cursor:pointer;font-size:12px;font-weight:650}
      .workflow-section-disclosure{border:1px solid var(--border,#d8dee8);border-radius:9px;padding:12px;margin-bottom:14px}
      .workflow-section-disclosure>summary{cursor:pointer;font-size:14px;font-weight:700}
      .workflow-section-disclosure[open]>summary{margin-bottom:10px}
      .workflow-step-title h3{font-size:14px;margin:3px 0 0}.workflow-step-type{font-size:10px;opacity:.65;text-transform:uppercase;letter-spacing:.04em}
      .workflow-blocked-reasons{margin:10px 0;padding:9px 9px 9px 26px;background:var(--muted,#f5f7fa);border-radius:7px;font-size:11px;line-height:1.5}
      .workflow-step-actions,.workflow-waiver-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-top:11px}
      .workflow-failure-row{display:flex;gap:8px;grid-column:1/-1}
      .workflow-fact{border-top:1px solid var(--border,#d8dee8);padding:11px 0}
      .workflow-fact-key{font-size:12px;font-weight:700;margin-bottom:7px;overflow-wrap:anywhere}
      .workflow-fact-fields{display:grid;grid-template-columns:minmax(140px,180px) minmax(180px,1fr) minmax(180px,1fr) auto;gap:7px}
      .workflow-fact-fields input,.workflow-fact-fields select,.workflow-step-actions input,.workflow-failure-row input,.workflow-waiver-row input{width:100%;min-width:0;border:1px solid var(--border,#d8dee8);border-radius:7px;padding:9px;background:var(--panel,#fff);color:inherit;font:inherit;font-size:12px}
      .workflow-inline-message{display:block;margin-top:7px;color:var(--accent,#365e8d)}
      .workflow-step-footer{display:flex;flex-wrap:wrap;gap:12px;font-size:10px;opacity:.64;margin-top:10px}
      .workflow-refs{font-size:11px;margin-top:9px}.workflow-refs b{display:block;margin-bottom:4px}
      .workflow-evidence-support{margin-top:9px;border:1px solid var(--border,#d8dee8);border-radius:7px;padding:8px 10px}.workflow-evidence-support summary{cursor:pointer;font-size:11px;font-weight:650;color:var(--accent,#7fb9c2);list-style:none}.workflow-evidence-support summary::-webkit-details-marker{display:none}.workflow-evidence-support[open] summary{margin-bottom:7px}
      .workflow-events{display:grid;gap:8px}.workflow-event{border-left:2px solid var(--border,#d8dee8);padding:2px 0 3px 10px;font-size:11px}.workflow-event strong{display:block;font-size:11px}.workflow-event small{opacity:.65}
      .workflow-create-form{display:grid;grid-template-columns:1fr 1fr;gap:9px}.workflow-create-form label{display:grid;gap:4px;font-size:11px;font-weight:650}.workflow-create-form input,.workflow-create-form textarea,.workflow-create-form select{width:100%;border:1px solid var(--border,#d8dee8);border-radius:7px;padding:9px;background:var(--panel,#fff);color:inherit;font:inherit;font-size:12px}.workflow-create-form .wide{grid-column:1/-1}
      .workflow-workflow-tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}.workflow-workflow-tabs button{border:1px solid var(--border,#d8dee8);border-radius:7px;padding:7px 9px;background:transparent;color:inherit;font-size:11px;cursor:pointer}.workflow-workflow-tabs button.selected{background:var(--muted,#f5f7fa);border-color:var(--accent,#5675a5)}
      @media(max-width:900px){.workflow-grid{grid-template-columns:1fr}.workflow-fact-fields{grid-template-columns:1fr 1fr}.workflow-failure-row{flex-wrap:wrap}}
      @media(max-width:560px){.workflow-create-form{grid-template-columns:1fr}.workflow-create-form .wide{grid-column:auto}.workflow-fact-fields{grid-template-columns:1fr}.workflow-failure-row{display:grid;grid-template-columns:1fr}}
    `}</style>
    <div className="workspace-eyebrow">LEVEL 2 · RESEARCH PROJECTS · CONNECTED LEVEL 3 WORKFLOWS</div>
    <div className="workspace-title-row">
      <div><h1>Research projects</h1><p>Focused investigations linked to an umbrella programme, each with its own scientific question, evidence and workflow.</p></div>
      <div className="flex flex-wrap gap-2">
        <button className="workspace-primary" onClick={() => setShowProjectForm(value => !value)}><FolderPlus size={15}/> {showProjectForm ? "Hide initiation" : "Start investigation"}</button>
      </div>
    </div>
    <div className="workspace-callout">
      <ShieldCheck size={19}/><div><b>Workflow states are not scientific conclusions</b><p>Readiness is calculated from explicit facts and prerequisite steps. A step can only be completed with a recorded output. Computational predictions remain distinct from experimental observations.</p></div>
    </div>
    {notice && <div className="workspace-transfer-notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}
    {loadMessage && <div className="workspace-transfer-notice" role="status">{loadMessage}<button onClick={() => void refreshWorkspace()}>Retry</button></div>}

    {showProjectForm && <section className="workflow-panel">
      <div className="workspace-eyebrow">LEVEL 2 · RESEARCH PROJECT INITIATION</div>
      <h2>Describe what you want to investigate</h2>
      <p className="workflow-muted">Start with the scientific problem in your own words. The system retrieves literature first. It does not create a project until you review and approve the research question.</p>
      <form className="workflow-create-form" onSubmit={async event => {
        event.preventDefault();
        setRetrievalBusy(true); setNotice(""); setShowAllEvidence(false);
        const result = await retrieveResearchEvidence({ description: investigationBrief, programmeId: form.programmeId || undefined, domainKey: form.domainKey, populationContext: form.populationContext, biologicalContext: form.biologicalContext });
        setRetrievalBusy(false);
        if (!result.ok) { setRetrievedEvidence([]); setEvidenceThemes([]); setRetrievalSources([]); setNotice(result.message ?? "Evidence retrieval failed."); return; }
        setRetrievedEvidence(result.evidence);
        setEvidenceThemes(result.evidenceThemes ?? []);
        setRetrievalSources(result.sources ?? []);
        setRetrievalQuery(result.query);
        setRetrievedAt(result.retrievedAt);
        setProjectTitle(projectTitle || (investigationBrief.trim().split(/[.!?]/)[0].slice(0,100) || "Research investigation"));
        setApprovedQuestion("");
        setNotice(result.message || `Retrieved ${result.evidence.length} unique records across ${result.source}. Both providers were queried independently; review their source-specific coverage and original records below. ${result.excludedFutureDateCount ? `Excluded ${result.excludedFutureDateCount} records with future publication dates. ` : ""}Review the abstracts and original sources before approval.`);
      }}>
        <label className="wide">Research programme<select value={form.programmeId} onChange={event => {setForm({...form,programmeId:event.target.value});setRetrievedEvidence([]);setEvidenceThemes([]);setRetrievalSources([]);}}><option value="">No programme linked</option>{workspace?.programmes.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label className="wide">What do you want to investigate?<textarea required minLength={12} maxLength={4000} rows={6} value={investigationBrief} onChange={event=>{setInvestigationBrief(event.target.value);setRetrievedEvidence([]);setEvidenceThemes([]);}} placeholder="Describe the disease mechanism, biological problem, therapeutic opportunity or scientific uncertainty you want to investigate. You do not need to know the target or project title yet."/><span className="workflow-muted">{investigationBrief.length.toLocaleString()} / 4,000 characters. Your full brief is retained; the literature search uses a focused set of key concepts.</span></label>
        <label>Research domain<select value={form.domainKey} onChange={event=>setForm({...form,domainKey:event.target.value as typeof form.domainKey})}><option value="human_disease">Human disease / genetic disorder</option><option value="infectious_disease">Infectious disease / pathogen</option><option value="other_biological">Other biological research</option></select></label>
        <label>Population context<input value={form.populationContext} onChange={event=>setForm({...form,populationContext:event.target.value})} placeholder="e.g. children and adults; human clinical population"/></label>
        <label className="wide">Biological context<input value={form.biologicalContext} onChange={event=>setForm({...form,biologicalContext:event.target.value})} placeholder="Key organ, tissue, mechanism, target or biological process"/></label>
        <div className="wide"><button className="workspace-primary" type="submit" disabled={retrievalBusy || investigationBrief.trim().length<12}><RefreshCw size={14}/>{retrievalBusy ? "Retrieving literature…" : "Retrieve and assess literature"}</button></div>
      </form>
      {retrievedEvidence.length > 0 && <div className="workflow-panel" style={{marginTop:14}}>
        <div className="workspace-eyebrow">EVIDENCE RETRIEVAL · {retrievalSources.filter(source => source.retrievedCount > 0).map(source => source.provider.toUpperCase()).join(" + ")}</div><h2>Retrieved evidence ({retrievedEvidence.length} unique records)</h2>
        <p className="workflow-muted">Both Europe PMC and PubMed are searched independently. Matching articles are merged and deduplicated while their provider identifiers remain attached. Records are source material, not verified conclusions. Retrieved at {formatDate(retrievedAt)}.</p>
        <div className="workflow-template-meta">{retrievalSources.map(source => `${source.provider}: ${source.retrievedCount} unique linked records · ${source.totalHits} matching records reported${source.passCount !== undefined ? ` · ${source.passCount} search passes completed` : ""}${source.failedPassCount ? ` · ${source.failedPassCount} search passes failed` : ""}${source.error ? ` · provider issue: ${source.error}` : ""}`).join(" | ")}</div>
        {(() => { const summary = summarizeEvidenceRelevance(retrievedEvidence); return <section className="workflow-panel" aria-label="Evidence relevance report" style={{marginTop:12}}><div className="workspace-eyebrow">EVIDENCE RELEVANCE REPORT</div><h3>Automated relevance assessment</h3><p className="workflow-muted">Records are assessed against the research brief, domain, population and biological context. This transparent lexical screen prioritises review; it does not replace abstract/full-text screening or scientific judgement. Original retrieval records remain preserved.</p><div className="grid grid-cols-2 md:grid-cols-4 gap-2">{[["Directly relevant",summary.direct],["Indirectly relevant",summary.indirect],["Uncertain",summary.uncertain],["Not relevant",summary.not_relevant]].map(([label,count])=><div key={label} className="rounded-lg border border-slate-700 p-3"><b className="block text-lg">{count}</b><span className="text-xs text-slate-400">{label}</span></div>)}</div></section>; })()}
        <section className="workflow-panel" style={{marginTop:12}}>
          <div className="workspace-eyebrow">PRELIMINARY EVIDENCE THEMES</div>
          <h3>Recurring evidence concepts for review</h3>
          <p className="workflow-muted">These concepts are extracted from phrases recurring across distinct retrieved records, including abstracts where supplied. They are prompts for scientific review, not validated hypotheses or recommendations. Check whether each is relevant to your population and research problem before drafting a question.</p>
          {evidenceThemes.length ? evidenceThemes.map(theme=><article className="workflow-template" key={theme.theme}>
            <div className="workflow-template-meta">Theme: {theme.theme} · appears in {theme.supportCount} retrieved records</div>
            <h3>{theme.direction}</h3>
            <p className="workflow-muted">{theme.evidenceBasis}</p>
            <details className="workflow-evidence-support">
              <summary>View supporting records ({theme.supportingEvidence.length})</summary>
              <div className="workflow-refs">{theme.supportingEvidence.map(ref=><div key={ref.sourceId}><a href={ref.url} target="_blank" rel="noreferrer">{ref.title}</a> · {ref.year || "Year not supplied"} · {ref.sourceId}</div>)}</div>
            </details>
            <button className="workspace-secondary" type="button" onClick={()=>setApprovedQuestion(theme.direction)}>Use as starting point for question</button>
          </article>) : <p className="workflow-muted">The retrieved set did not contain a recurring term across at least two records. No direction has been inferred. Broaden the search or review the articles manually.</p>}
        </section>
        {retrievedEvidence.filter(item => item.relevance === "direct" || item.relevance === "indirect").slice(0, showAllEvidence ? retrievedEvidence.length : 2).map((item: RetrievedEvidence,index:number)=><article className="workflow-template" key={item.sourceId ?? index}>
          <div className="workflow-template-meta">{item.relevance === "direct" ? "DIRECTLY RELEVANT" : "INDIRECTLY RELEVANT"}</div><h3>{item.title}</h3><div className="workflow-template-meta">{item.authors} · {item.year || "Date not supplied"} · {(item.sourceRefs?.length ? item.sourceRefs.map(ref => `${ref.source} (${ref.sourceId})`).join(" · ") : `${item.source} (${item.sourceId})`)}</div>
          {item.abstract ? <p>{item.abstract}</p> : <p className="workflow-muted">No abstract was supplied by the source record.</p>}
          {item.relevanceReasons?.length ? <p className="workflow-muted">Assessment: {item.relevanceReasons.join("; ")}</p> : null}<a href={item.url} target="_blank" rel="noreferrer">Open original record</a>
        </article>)}
        {retrievedEvidence.filter(item => item.relevance === "direct" || item.relevance === "indirect").length > 2 && <div className="flex flex-wrap items-center gap-3" style={{margin:"10px 0 16px"}}>
          <span className="workflow-muted">Showing {showAllEvidence ? retrievedEvidence.filter(item => item.relevance === "direct" || item.relevance === "indirect").length : 2} relevant and indirectly relevant records.</span>
          <button className="workspace-secondary" type="button" aria-expanded={showAllEvidence} onClick={() => setShowAllEvidence(value => !value)}>
            {showAllEvidence ? "Show fewer records" : `Show all ${retrievedEvidence.filter(item => item.relevance === "direct" || item.relevance === "indirect").length} relevant records`}
          </button>
        </div>}
        {retrievedEvidence.some(item => item.relevance === "uncertain" || item.relevance === "not_relevant") && <details className="workflow-evidence-support"><summary>Review uncertain and excluded records ({retrievedEvidence.filter(item => item.relevance === "uncertain" || item.relevance === "not_relevant").length})</summary>{retrievedEvidence.filter(item => item.relevance === "uncertain" || item.relevance === "not_relevant").map(item=><article className="workflow-template" key={item.sourceId}><div className="workflow-template-meta">{item.relevance === "uncertain" ? "UNCERTAIN · HUMAN REVIEW REQUIRED" : "NOT RELEVANT TO CURRENT QUESTION"}</div><h3>{item.title}</h3><p className="workflow-muted">{item.relevanceReasons?.join("; ")}</p><a href={item.url} target="_blank" rel="noreferrer">Open original record</a></article>)}</details>}
        <form className="workflow-create-form" onSubmit={createProject}>
          <div className="wide"><div className="workspace-eyebrow">YOUR SCIENTIFIC REVIEW AND APPROVAL</div></div>
          <label className="wide">Proposed project title<input required minLength={3} maxLength={240} value={projectTitle} onChange={event=>setProjectTitle(event.target.value)}/></label>
          <label className="wide">Research question to approve<textarea required minLength={10} maxLength={1200} rows={3} value={approvedQuestion} onChange={event=>setApprovedQuestion(event.target.value)}/></label>
          <div className="wide"><p className="workflow-muted">Approval creates one project and saves retrieved source records and the retrieval timestamp in its provenance metadata. It does not claim that the literature proves a treatment works.</p><button className="workspace-primary" disabled={busy || !projectTitle.trim() || approvedQuestion.trim().length<10}>{busy ? "Creating approved project…" : "Approve question and establish project"}</button></div>
        </form>
      </div>}
    </section>}<div className="workflow-grid">
      <aside>
        <section className="workflow-panel">
          <h2>Projects <span className="workflow-muted">({visibleProjects.length})</span></h2>
          {visibleProjects.map(project=><button key={project.id} className={`workflow-project ${selectedProjectId===project.id?"selected":""}`} onClick={()=>{setSelectedProjectId(project.id);setSelectedWorkflowId("");}}>
            <strong>{project.title}</strong><small>{project.status.replaceAll("_"," ")} · updated {formatDate(project.updated_at)}</small>
          </button>)}
          {workspace && !visibleProjects.length && <p className="workflow-muted">No research projects yet. Describe an investigation above to retrieve evidence and establish the first project.</p>}
        </section>
        {selectedProject && <section className="workflow-panel">
          <div className="workspace-eyebrow">LEVEL 3 · CONNECTED RESEARCH WORKFLOWS</div><h2>Available scientific pathways</h2><p className="workflow-muted">Pathways are ranked by transparent keyword overlap between the approved question and each published template. This is a navigation aid, not a scientific validity score. Review the scope before starting a pathway. Each workflow is version-pinned and records its evidence, outputs and execution history.</p>
          {recommendedTemplates.map(template=><article className="workflow-template" key={template.id}>
            <div className="workflow-template-meta">{template.discipline.replaceAll("_"," ")} · v{template.version} · Best current match</div>
            <h3>{template.title}</h3><p>{template.description}</p>{template.matchedTerms.length > 0 && <p className="workflow-muted">Matched concepts: {template.matchedTerms.slice(0,5).join(", ")}</p>}
            <p className="workflow-muted">Start this pathway first. Other pathways are optional and should only be started when the research question and evidence justify them.</p>
            {(() => { const existing = details?.workflows.find(workflow => workflow.template_id === template.id || workflow.template_key === template.template_key); return existing ? <button className="workspace-secondary" onClick={()=>setSelectedWorkflowId(existing.id)}><Play size={13}/> Open existing workflow · {String(existing.status).replaceAll("_"," ")}</button> : <button className="workspace-secondary" disabled={busy} onClick={()=>void startWorkflow(template.id)}><Plus size={13}/> Start this pathway</button>; })()}
          </article>)}
          {alternativeTemplates.length > 0 && <details className="workflow-pathway-group">
            <summary>Other potentially relevant pathways ({alternativeTemplates.length}) · optional</summary>
            <p className="workflow-muted">These have some topic overlap but are not the first recommended route. Review their purpose before starting one.</p>
            {alternativeTemplates.map(template=><article className="workflow-template" key={template.id}>
              <div className="workflow-template-meta">{template.discipline.replaceAll("_"," ")} · v{template.version} · Secondary match</div>
              <h3>{template.title}</h3><p>{template.description}</p>
              <p className="workflow-muted">Matched concepts: {template.matchedTerms.slice(0,5).join(", ")}</p>
              {(() => { const existing = details?.workflows.find(workflow => workflow.template_id === template.id || workflow.template_key === template.template_key); return existing ? <button className="workspace-secondary" onClick={()=>setSelectedWorkflowId(existing.id)}><Play size={13}/> Open existing workflow · {String(existing.status).replaceAll("_"," ")}</button> : <button className="workspace-secondary" disabled={busy} onClick={()=>void startWorkflow(template.id)}><Plus size={13}/> Start optional pathway</button>; })()}
            </article>)}
          </details>}
          {!recommendedTemplates.length && <p className="workflow-muted">No pathway met the minimum relevance threshold for this project's question. Do not start an unrelated workflow. Refine the question or choose a pathway only after reviewing its scope.</p>}
          {workspace && !workspace.templates.length && <p className="workflow-muted">No published workflow templates are available.</p>}
        </section>}
      </aside>

      <main>
        {selectedProject && details?.project && <section className="workflow-panel">
          <div className="workspace-eyebrow">SELECTED RESEARCH PROJECT</div>
          <h2>{selectedProject.title}</h2>
          <p>{selectedProject.objective}</p>
          {selectedProject.research_question && <p className="workflow-muted">Research question: {selectedProject.research_question}</p>}
          {Array.isArray(selectedProject.metadata?.evidence_sources) && selectedProject.metadata.evidence_sources.length > 0 && <section className="workflow-refs">
            <b>Project evidence provenance</b>
            <p className="workflow-muted">{selectedProject.metadata.evidence_sources.length} retrieved source records · Retrieved {formatDate(selectedProject.metadata.evidence_retrieved_at)}</p>
            {selectedProject.metadata.evidence_relevance_summary && <p className="workflow-muted">Direct: {selectedProject.metadata.evidence_relevance_summary.direct ?? 0} · Indirect: {selectedProject.metadata.evidence_relevance_summary.indirect ?? 0} · Uncertain: {selectedProject.metadata.evidence_relevance_summary.uncertain ?? 0} · Not relevant: {selectedProject.metadata.evidence_relevance_summary.not_relevant ?? 0}</p>}
            {selectedProject.metadata.evidence_sources.filter((source: AnyRow)=>source.relevance==="direct"||source.relevance==="indirect").map((source: AnyRow,index:number)=><div key={source.sourceId ?? index}><span className="workflow-template-meta">{source.relevance === "direct" ? "DIRECT" : "INDIRECT"} · </span><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> · {source.sourceId} · {source.year || "Year not supplied"}</div>)}
            {selectedProject.metadata.evidence_sources.some((source: AnyRow)=>source.relevance==="uncertain"||source.relevance==="not_relevant") && <details className="workflow-evidence-support"><summary>View uncertain and excluded source records ({selectedProject.metadata.evidence_sources.filter((source: AnyRow)=>source.relevance==="uncertain"||source.relevance==="not_relevant").length})</summary>{selectedProject.metadata.evidence_sources.filter((source: AnyRow)=>source.relevance==="uncertain"||source.relevance==="not_relevant").map((source: AnyRow,index:number)=><div key={source.sourceId ?? index}><span className="workflow-template-meta">{source.relevance === "uncertain" ? "UNCERTAIN" : "NOT RELEVANT"} · </span><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> · {source.sourceId}</div>)}</details>}
          </section>}
          <div className="workflow-muted">Created {formatDate(selectedProject.created_at)} · Project status: {selectedProject.status}</div>
          <div className="workflow-workflow-tabs">
            {details.workflows.map(workflow=><button key={workflow.id} className={selectedWorkflowId===workflow.id?"selected":""} onClick={()=>setSelectedWorkflowId(workflow.id)}>
              {workflow.template_key.replaceAll("_"," ")} · v{workflow.template_version}
            </button>)}
          </div>
          {!details.workflows.length && <p className="workflow-muted">No workflow has been started for this project. Choose a published pathway on the left.</p>}
        </section>}

        {activeWorkflow && <section className="workflow-panel">
          <div className="workspace-title-row">
            <div><div className="workspace-eyebrow">WORKFLOW INSTANCE · {activeWorkflow.template_key} v{activeWorkflow.template_version}</div><h2>{activeWorkflow.template_key.replaceAll("_"," ")}</h2></div>
            <Status value={activeWorkflow.status}/>
          </div>
          <div className="workflow-muted">Started {formatDate(activeWorkflow.started_at)} · Pinned template: {activeWorkflow.template_key} v{activeWorkflow.template_version}</div>
          <h2 style={{marginTop:18}}>Workflow steps</h2>
          {workflowSteps.map(step=><StepCard key={step.id} step={step} onChanged={()=>refreshDetails()}/>)}
        </section>}

        {selectedProject && <ResearchProjectRecordLinks projectId={selectedProject.id}/>}

        {activeWorkflow && <section className="workflow-panel">
          <details className="workflow-section-disclosure">
            <summary>Prerequisite facts ({requiredFactKeys.length}) · expand when ready to record evidence</summary>
            <p className="workflow-muted">Record explicit Yes/No findings with a rationale. Unknown is not the same as No. Changing a fact recalculates only steps that have not started. Do not guess or mark a fact Yes/No without evidence; leave it not established until you can support it.</p>
            {requiredFactKeys.map(key=><FactEditor key={key} factKey={key} workflowInstanceId={activeWorkflow.id} current={factMap.get(key)} onSaved={()=>refreshDetails()}/>)}
          </details>
        </section>}

        {activeWorkflow && <section className="workflow-panel">
          <details className="workflow-section-disclosure">
            <summary><History size={15} style={{verticalAlign:"-2px"}}/> Workflow event history ({workflowEvents.length})</summary>
            <div className="workflow-events">
              {workflowEvents.map(event=><div className="workflow-event" key={event.id}>
                <strong>{event.event_type.replaceAll("_"," ")}{event.to_status ? ` · ${event.to_status.replaceAll("_"," ")}` : ""}</strong>
                <small>{formatDate(event.occurred_at)}{event.from_status ? ` · ${event.from_status} → ${event.to_status}` : ""}</small>
                {event.details?.factKey && <div>{event.details.factKey}: {String(event.details.value)}</div>}
                {event.details?.stepKey && <div>{event.details.stepKey}</div>}
              </div>)}
              {!workflowEvents.length && <p className="workflow-muted">No workflow events recorded.</p>}
            </div>
          </details>
        </section>}

        {!selectedProject && <section className="workflow-panel"><h2>Start with a research project</h2><p className="workflow-muted">A project holds the scientific objective. A workflow instance records one versioned pathway through that objective.</p><button className="workspace-primary" onClick={()=>setShowProjectForm(true)}><FolderPlus size={14}/> Create first project</button></section>}
      </main>
    </div>
  </WorkspaceShell>;
}
