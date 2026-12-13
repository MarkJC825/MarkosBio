"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, FolderPlus, History, Play, Plus, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-modules";
import { ResearchProjectRecordLinks } from "@/components/research-project-record-links";
import {
  createResearchProject,
  initialiseScdResearchPortfolio,
  getProjectWorkflowDetails,
  listResearchWorkspace,
  recordScientificWorkflowFact,
  startScientificWorkflow,
  transitionScientificWorkflowStep,
} from "@/app/actions/scientific-workflows";

type AnyRow = Record<string, any>;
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
    {Array.isArray(step.blocked_reasons) && step.blocked_reasons.length > 0 && <ul className="workflow-blocked-reasons">{step.blocked_reasons.map((reason: string) => <li key={reason}>{reason}</li>)}</ul>}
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
  </article>;
}

export function ResearchProjectsModule() {
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [details, setDetails] = useState<DetailData | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedWorkflowId, setSelectedWorkflowId] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [form, setForm] = useState({ title: "", objective: "", researchQuestion: "", programmeId: "", diseaseInvestigationId: "", domainKey: "other_biological" as "human_disease" | "infectious_disease" | "other_biological", populationContext: "", biologicalContext: "", genotypeScope: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadMessage, setLoadMessage] = useState("");

  async function refreshWorkspace() {
    const result = await listResearchWorkspace();
    if (!result.ok) { setLoadMessage(result.message ?? "Could not load the research workspace."); return; }
    setWorkspace(result);
    setLoadMessage("");
    if (!selectedProjectId && result.projects.length) setSelectedProjectId(result.projects[0].id);
  }

  async function refreshDetails(projectId = selectedProjectId) {
    if (!projectId) { setDetails(null); return; }
    const result = await getProjectWorkflowDetails(projectId);
    if (!result.ok) { setNotice(result.message ?? "The operation could not be completed."); return; }
    setDetails(result);
    if (!selectedWorkflowId && result.workflows.length) setSelectedWorkflowId(result.workflows[0].id);
    if (selectedWorkflowId && !result.workflows.some((workflow: AnyRow) => workflow.id === selectedWorkflowId)) {
      setSelectedWorkflowId(result.workflows[0]?.id ?? "");
    }
  }

  useEffect(() => { void refreshWorkspace(); }, []);
  useEffect(() => { void refreshDetails(selectedProjectId); }, [selectedProjectId]);

  async function createProject(event: FormEvent) {
    event.preventDefault(); setBusy(true); setNotice("");
    const result = await createResearchProject(form);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The operation could not be completed."); return; }
    setForm({ title: "", objective: "", researchQuestion: "", programmeId: "", diseaseInvestigationId: "", domainKey: "other_biological", populationContext: "", biologicalContext: "", genotypeScope: "" });
    setShowProjectForm(false); setSelectedProjectId(result.project.id);
    setNotice("Research project created in Supabase.");
    await refreshWorkspace();
  }

  async function initialiseScdPortfolio() {
    const programme = workspace?.programmes.find(item => /sickle cell/i.test(item.name));
    if (!programme) { setNotice("Create or select the Sickle Cell Disease Research Programme first."); return; }
    setBusy(true); setNotice("");
    const result = await initialiseScdResearchPortfolio(programme.id);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "Could not initialise the SCD research portfolio."); return; }
    setNotice(result.message);
    await refreshWorkspace();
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

  const selectedProject = workspace?.projects.find(project => project.id === selectedProjectId);
  const activeWorkflow = details?.workflows.find(workflow => workflow.id === selectedWorkflowId);
  const workflowSteps = details?.steps.filter(step => step.workflow_instance_id === selectedWorkflowId) ?? [];
  const workflowFacts = details?.facts.filter(fact => fact.workflow_instance_id === selectedWorkflowId) ?? [];
  const workflowEvents = details?.events.filter(event => event.workflow_instance_id === selectedWorkflowId) ?? [];
  const factMap = useMemo(() => new Map(workflowFacts.map(fact => [fact.fact_key, fact])), [workflowFacts]);
  const requiredFactKeys = useMemo(() => [...new Set(workflowSteps.flatMap(step => [
    ...(step.required_facts ?? []), ...(step.optional_when ? [step.optional_when] : [])
  ]))].sort(), [workflowSteps]);

  return <WorkspaceShell active="Research Projects" dataMode="supabase">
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
      .workflow-events{display:grid;gap:8px}.workflow-event{border-left:2px solid var(--border,#d8dee8);padding:2px 0 3px 10px;font-size:11px}.workflow-event strong{display:block;font-size:11px}.workflow-event small{opacity:.65}
      .workflow-create-form{display:grid;grid-template-columns:1fr 1fr;gap:9px}.workflow-create-form label{display:grid;gap:4px;font-size:11px;font-weight:650}.workflow-create-form input,.workflow-create-form textarea,.workflow-create-form select{width:100%;border:1px solid var(--border,#d8dee8);border-radius:7px;padding:9px;background:var(--panel,#fff);color:inherit;font:inherit;font-size:12px}.workflow-create-form .wide{grid-column:1/-1}
      .workflow-workflow-tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}.workflow-workflow-tabs button{border:1px solid var(--border,#d8dee8);border-radius:7px;padding:7px 9px;background:transparent;color:inherit;font-size:11px;cursor:pointer}.workflow-workflow-tabs button.selected{background:var(--muted,#f5f7fa);border-color:var(--accent,#5675a5)}
      @media(max-width:900px){.workflow-grid{grid-template-columns:1fr}.workflow-fact-fields{grid-template-columns:1fr 1fr}.workflow-failure-row{flex-wrap:wrap}}
      @media(max-width:560px){.workflow-create-form{grid-template-columns:1fr}.workflow-create-form .wide{grid-column:auto}.workflow-fact-fields{grid-template-columns:1fr}.workflow-failure-row{display:grid;grid-template-columns:1fr}}
    `}</style>
    <div className="workspace-eyebrow">PROGRAMME PORTFOLIO · VERSIONED SCIENTIFIC WORKFLOWS</div>
    <div className="workspace-title-row">
      <div><h1>Research projects</h1><p>Focused investigations linked to an umbrella programme, each with its own scientific question, evidence and workflow.</p></div>
      <div className="flex flex-wrap gap-2">
        {workspace?.programmes.some(item => /sickle cell/i.test(item.name)) && <button className="workspace-secondary" disabled={busy} onClick={() => void initialiseScdPortfolio()}>{busy ? "Preparing portfolio…" : "Initialise SCD portfolio · 9 projects"}</button>}
        <button className="workspace-primary" onClick={() => setShowProjectForm(value => !value)}><FolderPlus size={15}/> New project</button>
      </div>
    </div>
    <div className="workspace-callout">
      <ShieldCheck size={19}/><div><b>Workflow states are not scientific conclusions</b><p>Readiness is calculated from explicit facts and prerequisite steps. A step can only be completed with a recorded output. Computational predictions remain distinct from experimental observations.</p></div>
    </div>
    {notice && <div className="workspace-transfer-notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}
    {loadMessage && <div className="workspace-transfer-notice" role="status">{loadMessage}<button onClick={() => void refreshWorkspace()}>Retry</button></div>}

    {showProjectForm && <section className="workflow-panel">
      <h2>Create a research project</h2>
      <form className="workflow-create-form" onSubmit={createProject}>
        <label>Project title<input required minLength={2} maxLength={240} value={form.title} onChange={event => setForm({...form,title:event.target.value})} placeholder="e.g. Renal trajectory in sickle cell disease"/></label>
        <label>Research domain<select value={form.domainKey} onChange={event => setForm({...form,domainKey:event.target.value as typeof form.domainKey})}><option value="human_disease">Human disease / genetic disorder</option><option value="infectious_disease">Infectious disease / pathogen</option><option value="other_biological">Other biological research</option></select></label>
        <label>Population context<input value={form.populationContext} onChange={event => setForm({...form,populationContext:event.target.value})} placeholder="e.g. Children and adults with SCD in East Africa"/></label>
        <label>Biological context<input value={form.biologicalContext} onChange={event => setForm({...form,biologicalContext:event.target.value})} placeholder="e.g. Inherited haemoglobinopathy; HbS polymerisation"/></label>
        <label>Genotype / subgroup scope<input value={form.genotypeScope} onChange={event => setForm({...form,genotypeScope:event.target.value})} placeholder="e.g. HbSS, HbSC, HbS/β0, HbS/β+; stratify analyses"/></label>
        <label>Research question<input value={form.researchQuestion} onChange={event => setForm({...form,researchQuestion:event.target.value})} placeholder="What do you need to establish?"/></label>
        <label className="wide">Scientific objective<textarea required minLength={2} maxLength={1200} rows={3} value={form.objective} onChange={event => setForm({...form,objective:event.target.value})} placeholder="Describe the intended research outcome and scope."/></label>
        <label>Programme (optional)<select value={form.programmeId} onChange={event => setForm({...form,programmeId:event.target.value})}><option value="">No programme linked</option>{workspace?.programmes.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Disease investigation (optional)<select value={form.diseaseInvestigationId} onChange={event => setForm({...form,diseaseInvestigationId:event.target.value})}><option value="">No investigation linked</option>{workspace?.investigations.map(row=><option key={row.id} value={row.id}>{row.name} · {row.disease}</option>)}</select></label>
        <div className="wide"><button className="workspace-primary" disabled={busy}>{busy ? "Saving…" : "Create research project"}</button></div>
      </form>
    </section>}

    <div className="workflow-grid">
      <aside>
        <section className="workflow-panel">
          <h2>Projects <span className="workflow-muted">({workspace?.projects.length ?? 0})</span></h2>
          {workspace?.projects.map(project=><button key={project.id} className={`workflow-project ${selectedProjectId===project.id?"selected":""}`} onClick={()=>{setSelectedProjectId(project.id);setSelectedWorkflowId("");}}>
            <strong>{project.title}</strong><small>{project.status.replaceAll("_"," ")} · updated {formatDate(project.updated_at)}</small>
          </button>)}
          {workspace && !workspace.projects.length && <p className="workflow-muted">No research projects yet. Create a project to begin.</p>}
        </section>
        {selectedProject && <section className="workflow-panel">
          <h2>Published pathways</h2>
          {workspace?.templates.map(template=><article className="workflow-template" key={template.id}>
            <div className="workflow-template-meta">{template.discipline.replaceAll("_"," ")} · v{template.version}</div>
            <h3>{template.title}</h3><p>{template.description}</p>
            <button className="workspace-secondary" disabled={busy} onClick={()=>void startWorkflow(template.id)}><Plus size={13}/> Start for this project</button>
          </article>)}
          {workspace && !workspace.templates.length && <p className="workflow-muted">No published workflow templates are available.</p>}
        </section>}
      </aside>

      <main>
        {selectedProject && details?.project && <section className="workflow-panel">
          <div className="workspace-eyebrow">SELECTED RESEARCH PROJECT</div>
          <h2>{selectedProject.title}</h2>
          <p>{selectedProject.objective}</p>
          {selectedProject.research_question && <p className="workflow-muted">Research question: {selectedProject.research_question}</p>}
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
          <h2>Prerequisite facts</h2>
          <p className="workflow-muted">Record explicit Yes/No findings with a rationale. Unknown is not the same as No. Changing a fact recalculates only steps that have not started.</p>
          {requiredFactKeys.map(key=><FactEditor key={key} factKey={key} workflowInstanceId={activeWorkflow.id} current={factMap.get(key)} onSaved={()=>refreshDetails()}/>)}
        </section>}

        {activeWorkflow && <section className="workflow-panel">
          <h2><History size={15} style={{verticalAlign:"-2px"}}/> Workflow event history</h2>
          <div className="workflow-events">
            {workflowEvents.map(event=><div className="workflow-event" key={event.id}>
              <strong>{event.event_type.replaceAll("_"," ")}{event.to_status ? ` · ${event.to_status.replaceAll("_"," ")}` : ""}</strong>
              <small>{formatDate(event.occurred_at)}{event.from_status ? ` · ${event.from_status} → ${event.to_status}` : ""}</small>
              {event.details?.factKey && <div>{event.details.factKey}: {String(event.details.value)}</div>}
              {event.details?.stepKey && <div>{event.details.stepKey}</div>}
            </div>)}
            {!workflowEvents.length && <p className="workflow-muted">No workflow events recorded.</p>}
          </div>
        </section>}

        {!selectedProject && <section className="workflow-panel"><h2>Start with a research project</h2><p className="workflow-muted">A project holds the scientific objective. A workflow instance records one versioned pathway through that objective.</p><button className="workspace-primary" onClick={()=>setShowProjectForm(true)}><FolderPlus size={14}/> Create first project</button></section>}
      </main>
    </div>
  </WorkspaceShell>;
}
