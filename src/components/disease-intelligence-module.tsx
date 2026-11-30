"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { BookOpen, Plus, Search, Trash2, ArrowUpRight, ShieldCheck } from "lucide-react";
import { makeId, useDemo, type DiseaseInvestigation } from "@/components/demo-provider";
import { WorkspaceShell } from "@/components/workspace-modules";

const initialForm = {
  name: "", disease: "", pathogen: "", pathogenType: "unknown",
  geographicScope: "", population: "", researchQuestion: "",
  evidenceSummary: "", sourceReferences: "", confidence: "unassessed" as DiseaseInvestigation["confidence"],
  priority: "routine" as DiseaseInvestigation["priority"],
  status: "proposed" as DiseaseInvestigation["status"],
};

export function DiseaseIntelligenceModule() {
  const { data, add, remove, ready } = useDemo();
  const [form, setForm] = useState(initialForm);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const records = useMemo(() => data.diseaseInvestigations.filter((record) =>
    [record.name, record.disease, record.pathogen, record.geographicScope, record.researchQuestion]
      .join(" ").toLowerCase().includes(query.toLowerCase())
  ), [data.diseaseInvestigations, query]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const record: DiseaseInvestigation = { ...form, id: makeId(), createdAt: new Date().toISOString() };
    add("diseaseInvestigations", record);
    setForm(initialForm);
    setOpen(false);
    setNotice("Disease investigation added to this local development workspace.");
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
      <button className="workspace-primary" type="submit">Save investigation</button>
    </form>}
    <div className="workspace-records">
      {!ready ? <div className="workspace-empty"><b>Loading workspace…</b></div> : records.length === 0 ?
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
            </div>
            {record.sourceReferences && <p className="workspace-disclaimer">Sources: {record.sourceReferences}</p>}
          </div>
          <button className="workspace-delete" onClick={() => remove("diseaseInvestigations", record.id)} aria-label="Delete investigation"><Trash2 size={15}/></button>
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
    <p className="workspace-disclaimer">Development-mode limitation: these investigation records are stored in this browser only. They are not yet synchronised to the MARKOS BIO Supabase database. Do not enter confidential, patient-identifiable or regulated research data.</p>
  </WorkspaceShell>;
}
