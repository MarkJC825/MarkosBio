"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { BookOpen, Plus, Search, Trash2, ArrowUpRight, ShieldCheck, CloudUpload, RefreshCw } from "lucide-react";
import { useDemo, type DiseaseInvestigation } from "@/components/demo-provider";
import { WorkspaceShell } from "@/components/workspace-modules";
import {
  createDiseaseInvestigation,
  deleteDiseaseInvestigation,
  importDiseaseInvestigations,
  listDiseaseInvestigations,
  type DiseaseInvestigationInput,
} from "@/app/actions/disease-investigations";

type RemoteRecord = {
  id: string;
  name: string;
  disease: string;
  pathogen: string | null;
  pathogen_type: string;
  geographic_scope: string | null;
  population: string | null;
  research_question: string | null;
  evidence_summary: string | null;
  source_references: string | null;
  confidence: string;
  priority: string;
  status: string;
  created_at: string;
  organisation_id: string;
  created_by: string | null;
};

const initialForm = {
  name: "", disease: "", pathogen: "", pathogenType: "unknown",
  geographicScope: "", population: "", researchQuestion: "",
  evidenceSummary: "", sourceReferences: "", confidence: "unassessed" as DiseaseInvestigation["confidence"],
  priority: "routine" as DiseaseInvestigation["priority"],
  status: "proposed" as DiseaseInvestigation["status"],
};

function toInput(record: DiseaseInvestigation): DiseaseInvestigationInput {
  return {
    id: record.id, name: record.name, disease: record.disease, pathogen: record.pathogen,
    pathogenType: record.pathogenType, geographicScope: record.geographicScope,
    population: record.population, researchQuestion: record.researchQuestion,
    evidenceSummary: record.evidenceSummary, sourceReferences: record.sourceReferences,
    confidence: record.confidence, priority: record.priority, status: record.status,
    createdAt: record.createdAt,
  };
}

function fromRemote(record: RemoteRecord): DiseaseInvestigation {
  return {
    id: record.id, name: record.name, disease: record.disease, pathogen: record.pathogen ?? "",
    pathogenType: record.pathogen_type, geographicScope: record.geographic_scope ?? "",
    population: record.population ?? "", researchQuestion: record.research_question ?? "",
    evidenceSummary: record.evidence_summary ?? "", sourceReferences: record.source_references ?? "",
    confidence: record.confidence as DiseaseInvestigation["confidence"],
    priority: record.priority as DiseaseInvestigation["priority"],
    status: record.status as DiseaseInvestigation["status"], createdAt: record.created_at,
  };
}

export function DiseaseIntelligenceModule() {
  const { data, remove, ready } = useDemo();
  const [remoteRecords, setRemoteRecords] = useState<DiseaseInvestigation[] | null>(null);
  const [remoteIds, setRemoteIds] = useState<Set<string>>(new Set());
  const [form, setForm] = useState(initialForm);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function refreshRemote() {
    const result = await listDiseaseInvestigations();
    if (!result.ok) {
      setRemoteRecords([]);
      setRemoteIds(new Set());
      setNotice(result.message ?? "The requested disease investigation action failed.");
      return false;
    }
    const mapped = (result.records as unknown as RemoteRecord[]).map(fromRemote);
    setRemoteRecords(mapped);
    setRemoteIds(new Set(mapped.map(record => record.id)));
    return true;
  }

  useEffect(() => { void refreshRemote(); }, []);

  const allRecords = useMemo(() => {
    const local = data.diseaseInvestigations;
    if (remoteRecords === null) return local;
    const localIds = new Set(local.map(record => record.id));
    return [...local, ...remoteRecords.filter(record => !localIds.has(record.id))];
  }, [data.diseaseInvestigations, remoteRecords]);

  const records = useMemo(() => allRecords.filter(record =>
    [record.name, record.disease, record.pathogen, record.geographicScope, record.researchQuestion]
      .join(" ").toLowerCase().includes(query.toLowerCase())
  ), [allRecords, query]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const result = await createDiseaseInvestigation(form);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The requested disease investigation action failed."); return; }
    setForm(initialForm);
    setOpen(false);
    setNotice("Investigation saved to the MARKOS BIO research database.");
    await refreshRemote();
  }

  async function transferLegacyRecords() {
    const legacy = data.diseaseInvestigations;
    if (!legacy.length) return;
    setBusy(true);
    const result = await importDiseaseInvestigations(legacy.map(toInput));
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The requested disease investigation action failed."); return; }
    legacy.forEach(record => remove("diseaseInvestigations", record.id));
    setNotice(`${result.count} legacy investigation(s) transferred and verified in Supabase. The browser copies have been cleared.`);
    await refreshRemote();
  }

  async function deleteRecord(record: DiseaseInvestigation) {
    if (!remoteIds.has(record.id)) {
      remove("diseaseInvestigations", record.id);
      return;
    }
    setBusy(true);
    const result = await deleteDiseaseInvestigation(record.id);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The requested disease investigation action failed."); return; }
    setNotice("Investigation deleted from the research database.");
    await refreshRemote();
  }

  return <WorkspaceShell active="Disease intelligence">
    <div className="workspace-eyebrow">DISEASE AND PATHOGEN RESEARCH</div>
    <div className="workspace-title-row">
      <div>
        <h1>Disease intelligence</h1>
        <p>Organise disease investigations, pathogen context, research priorities and the evidence behind them.</p>
      </div>
      <button className="workspace-primary" onClick={() => setOpen(!open)}><Plus size={15}/> New investigation</button>
    </div>
    <div className="workspace-callout">
      <ShieldCheck size={20}/>
      <div><b>Research intelligence, not an outbreak surveillance system</b>
        <p>This workspace structures research questions and sourced evidence. It does not monitor live outbreaks, issue alerts or replace national public-health surveillance systems.</p>
      </div>
    </div>
    {notice && <div className="workspace-transfer-notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}
    {ready && data.diseaseInvestigations.length > 0 && remoteRecords !== null && <div className="workspace-callout">
      <CloudUpload size={20}/>
      <div><b>{data.diseaseInvestigations.length} browser-stored investigation(s) awaiting transfer</b>
        <p>Transfer these legacy records into your authenticated MARKOS BIO organisation. Their original UUIDs and creation timestamps are preserved. Existing remote IDs are not overwritten.</p>
        <button className="workspace-primary" disabled={busy} onClick={transferLegacyRecords}><CloudUpload size={14}/> {busy ? "Transferring…" : "Transfer legacy records to Supabase"}</button>
      </div>
    </div>}
    <div className="workspace-toolbar">
      <div><b>{records.length}</b> investigations in this workspace</div>
      <label><Search size={15}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search disease investigations…"/></label>
    </div>
    {open && <form className="workspace-form" onSubmit={submit}>
      <div className="workspace-form-head"><div><b>New disease investigation</b><small>Use traceable sources and distinguish evidence from assumptions.</small></div><button type="button" onClick={() => setOpen(false)}>Close</button></div>
      <div className="workspace-fields">
        <label className="workspace-field"><span>Investigation title *</span><input required value={form.name} onChange={e => setForm(p => ({...p,name:e.target.value}))} placeholder="e.g. Regional investigation of emerging respiratory pathogen"/></label>
        <label className="workspace-field"><span>Disease / syndrome *</span><input required value={form.disease} onChange={e => setForm(p => ({...p,disease:e.target.value}))} placeholder="Disease or clinical syndrome"/></label>
        <label className="workspace-field"><span>Pathogen / suspected agent</span><input value={form.pathogen} onChange={e => setForm(p => ({...p,pathogen:e.target.value}))} placeholder="Name, species or provisional identifier"/></label>
        <label className="workspace-field"><span>Pathogen type</span><select value={form.pathogenType} onChange={e => setForm(p => ({...p,pathogenType:e.target.value}))}>{["unknown","virus","bacterium","parasite","fungus","prion","other"].map(x=><option key={x} value={x}>{x}</option>)}</select></label>
        <label className="workspace-field"><span>Geographic scope</span><input value={form.geographicScope} onChange={e => setForm(p => ({...p,geographicScope:e.target.value}))} placeholder="Country, region or multi-country area"/></label>
        <label className="workspace-field"><span>Population of interest</span><input value={form.population} onChange={e => setForm(p => ({...p,population:e.target.value}))} placeholder="Population or risk group under study"/></label>
        <label className="workspace-field wide"><span>Research question</span><textarea rows={3} value={form.researchQuestion} onChange={e => setForm(p => ({...p,researchQuestion:e.target.value}))} placeholder="What does this investigation seek to understand?"/></label>
        <label className="workspace-field wide"><span>Evidence summary and known uncertainties</span><textarea rows={4} value={form.evidenceSummary} onChange={e => setForm(p => ({...p,evidenceSummary:e.target.value}))} placeholder="Summarise sourced observations, what they support, and what remains unknown."/></label>
        <label className="workspace-field wide"><span>Source references</span><textarea rows={2} value={form.sourceReferences} onChange={e => setForm(p => ({...p,sourceReferences:e.target.value}))} placeholder="DOI, PubMed ID, accession, official report URL or dataset identifier"/></label>
        <label className="workspace-field"><span>Evidence confidence</span><select value={form.confidence} onChange={e => setForm(p => ({...p,confidence:e.target.value as DiseaseInvestigation["confidence"]}))}>{["unassessed","low","moderate","high"].map(x=><option key={x} value={x}>{x}</option>)}</select></label>
        <label className="workspace-field"><span>Research priority</span><select value={form.priority} onChange={e => setForm(p => ({...p,priority:e.target.value as DiseaseInvestigation["priority"]}))}>{["routine","elevated","high","critical"].map(x=><option key={x} value={x}>{x}</option>)}</select></label>
        <label className="workspace-field"><span>Investigation status</span><select value={form.status} onChange={e => setForm(p => ({...p,status:e.target.value as DiseaseInvestigation["status"]}))}>{["proposed","under_review","active","closed"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></label>
      </div>
      <button className="workspace-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save investigation to Supabase"}</button>
    </form>}
    <div className="workspace-records">
      {!ready || remoteRecords === null ? <div className="workspace-empty"><RefreshCw size={20}/><b>Loading research records…</b></div> : records.length === 0 ?
        <div className="workspace-empty"><BookOpen size={24}/><b>{query ? "No matching investigations" : "No disease investigations yet"}</b><p>Create an investigation to organise a disease question, pathogen context and its supporting evidence.</p><button onClick={() => setOpen(true)}>Create first investigation <ArrowUpRight size={14}/></button></div> :
        records.map(record => <article className="workspace-record" key={record.id}>
          <div className="workspace-record-main">
            <small>{record.disease}{record.pathogen ? " · " + record.pathogen : ""}</small>
            <h3>{record.name}</h3>
            <p>{record.researchQuestion || record.evidenceSummary || "No research question recorded yet."}</p>
            <div className="workspace-tags">
              <span>{record.geographicScope || "Geography not specified"}</span>
              <span>Priority: {record.priority}</span>
              <span>Evidence: {record.confidence}</span>
              <span>{record.status.replaceAll("_"," ")}</span>
              <span>{remoteIds.has(record.id) ? "SUPABASE" : "BROWSER COPY"}</span>
            </div>
            {record.sourceReferences && <p className="workspace-disclaimer">Sources: {record.sourceReferences}</p>}
          </div>
          <button className="workspace-delete" disabled={busy} onClick={() => void deleteRecord(record)} aria-label="Delete investigation"><Trash2 size={15}/></button>
        </article>)
      }
    </div>
    <div className="workspace-section-heading"><h2>Continue the research workflow</h2><p>Move from disease questions into specific biological and countermeasure investigations.</p></div>
    <div className="workspace-overview-grid">
      <Link className="workspace-lifecycle" href="/sequences"><span className="workspace-lifecycle-icon">01</span><span><b>Sequence validation</b><small>Validate imported pathogen or target sequences before downstream analysis.</small></span><ArrowUpRight size={15}/></Link>
      <Link className="workspace-lifecycle" href="/structures"><span className="workspace-lifecycle-icon">02</span><span><b>Structure inspection</b><small>Inspect protein structure files and retain source and version context.</small></span><ArrowUpRight size={15}/></Link>
      <Link className="workspace-lifecycle" href="/targets"><span className="workspace-lifecycle-icon">03</span><span><b>Biological targets</b><small>Register molecular targets and their supporting biological rationale.</small></span><ArrowUpRight size={15}/></Link>
      <Link className="workspace-lifecycle" href="/programmes"><span className="workspace-lifecycle-icon">04</span><span><b>Research programmes</b><small>Organise therapeutic discovery and related research programmes.</small></span><ArrowUpRight size={15}/></Link>
    </div>
    <p className="workspace-disclaimer">Database-backed mode requires an authenticated account with a MARKOS BIO research workspace. Browser-stored legacy records remain available until their transfer is verified.</p>
  </WorkspaceShell>;
}
