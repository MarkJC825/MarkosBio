"use client";

import { useEffect, useState, type FormEvent } from "react";
import { linkResearchProjectRecord, listResearchProjectRecordLinks, unlinkResearchProjectRecord } from "@/app/actions/research-project-record-links";

type LinkRow = {
  id: string; record_type: string; record_id: string; record_label: string;
  relationship: string; rationale?: string | null; workflow_step_id?: string | null;
  record_version_id?: string | null; created_at: string;
};

const recordTypes = [
  ["programme","Programme"],["disease_investigation","Disease investigation"],["target","Biological target"],
  ["compound","Compound"],["evidence_source","Evidence source"],["biological_record","Sequence / structure record"],
  ["pathogen_variant","Pathogen variant"],["vaccine_record","Vaccine research record"],
  ["immunoinformatics_analysis","Immunoinformatics analysis"],["diagnostic_record","Diagnostic research record"],
  ["experiment","Experiment"],["assay_result","Assay observation"],["screening_job","Screening job"],
  ["screening_result","Screening result"],["candidate_assessment","Candidate assessment"],
  ["scientific_candidate","Scientific candidate"],["scientific_engine_job","Scientific engine job"],
  ["research_artifact","Research artefact"],["research_file","Uploaded research file"],["molecular_analysis","Molecular analysis"]
] as const;

export function ResearchProjectRecordLinks({ projectId }: { projectId: string }) {
  const [rows,setRows]=useState<LinkRow[]>([]);
  const [recordType,setRecordType]=useState<string>("biological_record");
  const [recordId,setRecordId]=useState("");
  const [label,setLabel]=useState("");
  const [stepId,setStepId]=useState("");
  const [relationship,setRelationship]=useState("associated_with");
  const [rationale,setRationale]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");

  async function refresh() {
    const result=await listResearchProjectRecordLinks(projectId);
    if(result.ok)setRows(result.records as LinkRow[]);
    else setMessage(result.message ?? "Could not load linked scientific records.");
  }
  useEffect(()=>{void refresh();},[projectId]);

  async function submit(event:FormEvent) {
    event.preventDefault();setBusy(true);setMessage("");
    const result=await linkResearchProjectRecord({
      projectId,recordType:recordType as typeof recordTypes[number][0],recordId:recordId.trim(),
      label:label.trim()||undefined,workflowStepId:stepId.trim()||undefined,
      relationship:relationship as "associated_with"|"input_to"|"output_of"|"supports"|"contradicts"|"derived_from"|"measured_in"|"tests"|"reviewed_in"|"supersedes",
      rationale:rationale.trim()||undefined
    });
    setBusy(false);
    if(!result.ok){setMessage(result.message ?? "Could not link this scientific record.");return;}
    setRecordId("");setLabel("");setStepId("");setRationale("");
    setMessage("Scientific record linked to this project.");await refresh();
  }

  async function remove(id:string) {
    setBusy(true);setMessage("");
    const result=await unlinkResearchProjectRecord(id);
    setBusy(false);
    if(!result.ok){setMessage(result.message ?? "Could not remove this project link.");return;}
    setMessage("Project link removed. The original scientific record remains unchanged.");await refresh();
  }

  return <section className="workflow-panel">
    <h2>Shared scientific records</h2>
    <p className="workflow-muted">Link existing records from any research discipline. The original record remains in its own register; this project stores only a typed relationship and optional workflow context.</p>
    <form onSubmit={submit} className="workflow-create-form">
      <label>Record type<select value={recordType} onChange={e=>setRecordType(e.target.value)}>{recordTypes.map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
      <label>Existing record UUID<input required value={recordId} onChange={e=>setRecordId(e.target.value)} placeholder="Paste the existing record ID"/></label>
      <label>Display label (optional)<input value={label} onChange={e=>setLabel(e.target.value)} maxLength={240} placeholder="Leave blank to use the record's name"/></label>
      <label>Workflow step UUID (optional)<input value={stepId} onChange={e=>setStepId(e.target.value)} placeholder="Link to a step in this project"/></label>
      <label>Relationship<select value={relationship} onChange={e=>setRelationship(e.target.value)}>{["associated_with","input_to","output_of","supports","contradicts","derived_from","measured_in","tests","reviewed_in","supersedes"].map(v=><option key={v} value={v}>{v.replaceAll("_"," ")}</option>)}</select></label>
      <label>Rationale (optional)<input value={rationale} onChange={e=>setRationale(e.target.value)} maxLength={2000} placeholder="Why does this record belong in this project?"/></label>
      <div className="wide"><button className="workspace-primary" disabled={busy||recordId.trim().length<36}>{busy?"Saving…":"Link scientific record"}</button></div>
    </form>
    {message&&<small role="status" className="workflow-inline-message">{message}</small>}
    <div style={{display:"grid",gap:8,marginTop:14}}>
      {rows.map(row=><article key={row.id} style={{border:"1px solid var(--border)",borderRadius:8,padding:10,display:"flex",justifyContent:"space-between",gap:12,alignItems:"center"}}>
        <div style={{minWidth:0}}>
          <b style={{fontSize:12}}>{row.record_label}</b>
          <div className="workflow-muted">{row.record_type.replaceAll("_"," ")} · {row.relationship.replaceAll("_"," ")}{row.workflow_step_id?" · workflow step linked":""}</div>
          <div className="workflow-muted" style={{overflowWrap:"anywhere"}}>{row.record_id}</div>
          {row.rationale&&<div className="workflow-muted">{row.rationale}</div>}
        </div>
        <button className="workspace-secondary" disabled={busy} onClick={()=>void remove(row.id)}>Remove link</button>
      </article>)}
      {!rows.length&&<p className="workflow-muted">No scientific records have been linked to this project yet.</p>}
    </div>
  </section>;
}
