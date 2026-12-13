"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { BookOpen, Plus, Search, ArrowUpRight, ShieldCheck, CloudUpload, RefreshCw } from "lucide-react";
import { useDemo, type DiseaseInvestigation } from "@/components/demo-provider";
import { useActiveWorkspace } from "@/components/active-workspace-context";
import { WorkspaceShell } from "@/components/workspace-modules";
import { RecordDeleteButton } from "@/components/record-delete-button";
import { DualTrackTabs } from "@/components/dual-track-tabs";
import { getActiveProgrammePreference } from "@/app/actions/workspace-preferences";
import {
  createDiseaseInvestigation,
  updateDiseaseInvestigation,
  listDiseaseProgrammeOptions,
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
  status: "active" as DiseaseInvestigation["status"],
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
  const [programmes, setProgrammes] = useState<Array<{id:string;name:string}>>([]);
  const [selectedProgrammeIds, setSelectedProgrammeIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [programmeIdsByRecord, setProgrammeIdsByRecord] = useState<Record<string,string[]>>({});
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const { activeProgrammeId, setActiveProgrammeId } = useActiveWorkspace();
  const [activeProgrammeReady, setActiveProgrammeReady] = useState(false);
  const programmeChangeSeen = useRef(false);

  async function refreshRemote(programmeId?: string) {
    const result = await listDiseaseInvestigations(programmeId);
    if (!result.ok) {
      setRemoteRecords([]);
      setRemoteIds(new Set());
      setNotice(result.message ?? "The requested disease investigation action failed.");
      return false;
    }
    const rawRecords = result.records as unknown as Array<RemoteRecord & { programme_ids?: string[]; programme_id?: string | null }>;
    const mapped = rawRecords.map(fromRemote);
    setProgrammeIdsByRecord(Object.fromEntries(rawRecords.map(record => [record.id, record.programme_ids || (record.programme_id ? [record.programme_id] : [])])));
    setRemoteRecords(mapped);
    setRemoteIds(new Set(mapped.map(record => record.id)));
    return true;
  }

  useEffect(() => {
    let live = true;
    const onProgrammeChange = (event: Event) => {
      programmeChangeSeen.current = true;
      const nextId = (event as CustomEvent<string>).detail;
      const selected = typeof nextId === "string" ? nextId : "";
      setActiveProgrammeId(selected, { broadcast: false });
      setActiveProgrammeReady(true);
      setNotice("");
      void refreshRemote(selected);
    };
    window.addEventListener("markos-active-programme-change", onProgrammeChange);
    void listDiseaseProgrammeOptions().then(result => { if (result.ok) setProgrammes(result.programmes as Array<{id:string;name:string}>); });
    void getActiveProgrammePreference().then(result => {
      if (!live || programmeChangeSeen.current) return;
      if (result.ok) {
        setActiveProgrammeId(result.programmeId, { broadcast: false });
        setActiveProgrammeReady(true);
        void refreshRemote(result.programmeId);
      } else {
        setActiveProgrammeReady(true);
        setNotice(result.message ?? "Could not resolve the active programme.");
      }
    }).catch(() => {
      if (live) setActiveProgrammeReady(true);
    });
    return () => {
      live = false;
      window.removeEventListener("markos-active-programme-change", onProgrammeChange);
    };
  }, []);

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
    if (busy) return;
    setBusy(true);
    if (!activeProgrammeId) {
      setBusy(false);
      setNotice("Select an Active Programme in the top navigation before saving this investigation.");
      return;
    }
    const payload = { ...form, programmeId: selectedProgrammeIds[0] || activeProgrammeId, programmeIds: selectedProgrammeIds.length ? selectedProgrammeIds : [activeProgrammeId] };
    const result = editingId ? await updateDiseaseInvestigation({ ...payload, id: editingId }) : await createDiseaseInvestigation(payload);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The requested disease investigation action failed."); return; }
    setForm(initialForm); setSelectedProgrammeIds([]); setEditingId(null); setOpen(false);
    setNotice(editingId ? "Investigation and programme links updated." : "Investigation saved to the selected research programmes.");
    await refreshRemote();
  }

  function editInvestigation(record: DiseaseInvestigation) {
    setForm({ name:record.name,disease:record.disease,pathogen:record.pathogen || "",pathogenType:record.pathogenType || "unknown",geographicScope:record.geographicScope || "",population:record.population || "",researchQuestion:record.researchQuestion || "",evidenceSummary:record.evidenceSummary || "",sourceReferences:record.sourceReferences || "",confidence:record.confidence,priority:record.priority,status:record.status });
    setSelectedProgrammeIds(programmeIdsByRecord[record.id] || (activeProgrammeId ? [activeProgrammeId] : []));
    setEditingId(record.id); setOpen(true);
  }

  async function transferLegacyRecords() {
    const legacy = data.diseaseInvestigations;
    if (busy || !legacy.length) return;
    setBusy(true);
    if (!activeProgrammeId) {
      setBusy(false);
      setNotice("Select an Active Programme in the top navigation before transferring these investigations.");
      return;
    }
    const result = await importDiseaseInvestigations(legacy.map(toInput), activeProgrammeId);
    setBusy(false);
    if (!result.ok) { setNotice(result.message ?? "The requested disease investigation action failed."); return; }
    legacy.forEach(record => remove("diseaseInvestigations", record.id));
    setNotice(`${result.count} legacy investigation(s) transferred and verified in Supabase. The browser copies have been cleared.`);
    await refreshRemote();
  }



  return <WorkspaceShell active="Disease & pathogen intelligence">
    <main className="mx-auto max-w-7xl space-y-6 bg-slate-950 px-4 py-6 text-slate-100 sm:px-6">
    <DualTrackTabs programmeId={activeProgrammeId||undefined} active="therapeutics" therapeuticsHref="/disease-intelligence" vaccinesHref="/vaccines" />
    <div className="workspace-eyebrow">DISEASE &amp; PATHOGEN RESEARCH INTELLIGENCE</div>
    <div className="workspace-title-row">
      <div>
        <h1>Disease &amp; pathogen intelligence</h1>
        <p>Organise infectious-disease and non-infectious disease investigations, biological context, research priorities and sourced evidence. Pathogen details are only needed when the investigation concerns an infectious agent.</p>
      </div>
      <button className="workspace-primary" onClick={() => {if(open){setOpen(false);setEditingId(null);setForm(initialForm);setSelectedProgrammeIds([]);}else{setEditingId(null);setForm(initialForm);setSelectedProgrammeIds(activeProgrammeId?[activeProgrammeId]:[]);setOpen(true);}}}><Plus size={15}/> New investigation</button>
    </div>
    <p className="text-sm text-slate-400">Research intelligence and sourced evidence. This workspace is not a live outbreak surveillance system.</p>
    {activeProgrammeReady && !activeProgrammeId && <p className="text-sm text-amber-300" role="status">
      Select an Active Programme. Choose a programme in the top navigation before saving or transferring disease investigations.
    </p>}
    {notice && <div className="workspace-transfer-notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}
    {ready && data.diseaseInvestigations.length > 0 && remoteRecords !== null && <div className="flex flex-wrap items-center gap-3 text-sm text-cyan-200"><CloudUpload size={16}/><b>{data.diseaseInvestigations.length} browser-stored investigation(s) awaiting transfer</b><span>Legacy records can be transferred to the authenticated organisation.</span><button className="workspace-primary" disabled={busy} onClick={transferLegacyRecords}><CloudUpload size={14}/> {busy ? "Transferring…" : "Transfer legacy records to Supabase"}</button></div>}
    <div className="workspace-toolbar">
      <div><b>{records.length}</b> investigations in this workspace</div>
      <label><Search size={15}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search disease investigations…"/></label>
    </div>
    {open && <form className="workspace-form" onSubmit={submit}>
      <div className="workspace-form-head"><div><b>{editingId ? "Edit disease investigation" : "New disease investigation"}</b><small>Link this investigation to one or more programmes. The active programme is preselected when available.</small></div><button type="button" onClick={() => setOpen(false)}>Close</button></div>
      <div className="workspace-fields">
        <fieldset className="workspace-field wide"><legend>Linked research programmes *</legend><div className="flex flex-wrap gap-3">{programmes.map(programme => <label key={programme.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedProgrammeIds.includes(programme.id)} onChange={event => setSelectedProgrammeIds(current => event.target.checked ? [...current,programme.id] : current.filter(id => id !== programme.id))}/>{programme.name}</label>)}</div></fieldset>
        <label className="workspace-field"><span>Investigation title *</span><input required value={form.name} onChange={e => setForm(p => ({...p,name:e.target.value}))} placeholder="e.g. Molecular investigation of sickle cell disease"/></label>
        <label className="workspace-field"><span>Disease / syndrome *</span><input required value={form.disease} onChange={e => setForm(p => ({...p,disease:e.target.value}))} placeholder="e.g. Sickle cell disease, malaria, HIV infection"/></label>
        <label className="workspace-field"><span>Pathogen / organism <small className="text-slate-500">Optional for non-infectious disease research</small></span><input value={form.pathogen} onChange={e => setForm(p => ({...p,pathogen:e.target.value}))} placeholder="Name, species or provisional identifier"/></label>
        <label className="workspace-field"><span>Pathogen type <small className="text-slate-500">Only applicable when a pathogen is specified</small></span><select value={form.pathogenType} onChange={e => setForm(p => ({...p,pathogenType:e.target.value}))}>{[["unknown","Unknown / not yet classified"],["virus","Virus"],["bacterium","Bacterium"],["archaeon","Archaeon"],["protozoan","Protozoan"],["helminth","Helminth"],["fungus","Fungus"],["other","Other (including prions)"]].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="workspace-field wide"><span>Primary research question *</span><textarea required rows={3} value={form.researchQuestion} onChange={e => setForm(p => ({...p,researchQuestion:e.target.value}))} placeholder="What does this investigation seek to understand or discover?"/></label>
        <details className="workspace-optional-context"><summary>Additional context (optional)</summary><div className="workspace-fields"><label className="workspace-field"><span>Geographic scope</span><input value={form.geographicScope} onChange={e => setForm(p => ({...p,geographicScope:e.target.value}))} placeholder="Country, region or multi-country area"/></label>
        <label className="workspace-field"><span>Population of interest</span><input value={form.population} onChange={e => setForm(p => ({...p,population:e.target.value}))} placeholder="Population or risk group under study"/></label>
        <label className="workspace-field wide"><span>Evidence summary and known uncertainties</span><textarea rows={4} value={form.evidenceSummary} onChange={e => setForm(p => ({...p,evidenceSummary:e.target.value}))} placeholder="Summarise sourced observations, what they support, and what remains unknown."/></label>
        <label className="workspace-field wide"><span>Source references</span><textarea rows={2} value={form.sourceReferences} onChange={e => setForm(p => ({...p,sourceReferences:e.target.value}))} placeholder="DOI, PubMed ID, accession, official report URL or dataset identifier"/></label>
        <label className="workspace-field"><span>Evidence confidence</span><select value={form.confidence} onChange={e => setForm(p => ({...p,confidence:e.target.value as DiseaseInvestigation["confidence"]}))}>{["unassessed","low","moderate","high"].map(x=><option key={x} value={x}>{x}</option>)}</select></label>
        <label className="workspace-field"><span>Research priority</span><select value={form.priority} onChange={e => setForm(p => ({...p,priority:e.target.value as DiseaseInvestigation["priority"]}))}>{["routine","elevated","high","critical"].map(x=><option key={x} value={x}>{x}</option>)}</select></label>
        <label className="workspace-field"><span>Investigation status</span><select value={form.status} onChange={e => setForm(p => ({...p,status:e.target.value as DiseaseInvestigation["status"]}))}>{["proposed","under_review","active","closed"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></label>
      </div></details>
      </div>
      <button className="workspace-primary" type="submit" disabled={busy || !activeProgrammeReady || (!selectedProgrammeIds.length && !activeProgrammeId)}>{busy ? "Saving…" : editingId ? "Save investigation changes" : "Save investigation to selected programmes"}</button>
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
            {remoteIds.has(record.id) && <Link className="workspace-primary disease-next-step" href={`/targets?investigationId=${encodeURIComponent(record.id)}`}>Proceed to Biological Targets & Co-Pilot → <ArrowUpRight size={14}/></Link>}
            {!remoteIds.has(record.id) && <span className="workspace-disclaimer">Transfer this browser copy to the research database to continue to biological targets.</span>}
          </div>
          <button type="button" className="workspace-primary" onClick={() => editInvestigation(record)}>Open / edit</button><RecordDeleteButton recordName={record.name} disabled={busy} onDelete={async()=>{if(!remoteIds.has(record.id)){remove("diseaseInvestigations",record.id);return {ok:true};}return await deleteDiseaseInvestigation(record.id);}} onError={message=>setNotice(message)} onDeleted={()=>{setNotice("Investigation deleted.");void refreshRemote();}}/>
        </article>)
      }
    </div>
    <div className="workspace-section-heading"><h2>Research sequence</h2><p>Each saved investigation leads directly to target selection, sequence validation and structure inspection in the next workspace.</p></div>
    <p className="workspace-disclaimer">Database-backed mode requires an authenticated account with a MARKOS BIO research workspace. Browser-stored legacy records remain available until their transfer is verified.</p>
    </main>
  </WorkspaceShell>;
}
