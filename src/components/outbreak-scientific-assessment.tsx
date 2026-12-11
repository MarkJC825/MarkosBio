"use client";
import { useState } from "react";

type Assessment = {
  assessment: { id: string; assessment_status: string; evidence_score: number; confidence: string; assessed_at: string };
  evidence: { proteinName: string; organism: string; reviewedUniProtEntry: boolean; proteinExistence: string; functionAnnotations: string[]; geneOntologyTerms: Array<{id:string;term:string}>; linkedPdbStructures: string[]; essentialityLiterature: Array<{title:string;year:string;doi:string|null;pmid:string|null;url:string}>; humanHostSimilarity: {status:string;reason:string} };
  limitations: string[];
  interpretation: string;
};
type QsarResult = { status:string; predictionRunId?:string; inputCount?:number; predictedCount?:number; skippedCount?:number; notice?:string; details?:Array<{name:string;status:string;pIC50?:number;error?:string}>; error?:string };
export function OutbreakScientificAssessment({targetId,runId}:{targetId:string;runId?:string}) {
  const [assessment,setAssessment]=useState<Assessment|null>(null);
  const [qsar,setQsar]=useState<QsarResult|null>(null);
  const [busy,setBusy]=useState<"target"|"qsar"|null>(null);
  async function validateTarget(){
    if(!targetId)return;setBusy("target");setAssessment(null);
    try{const r=await fetch("/api/targets/validate-evidence",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({targetId})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Assessment failed.");setAssessment(d);}catch(e){setAssessment({assessment:{id:"",assessment_status:"failed",evidence_score:0,confidence:"low",assessed_at:""},evidence:{proteinName:"",organism:"",reviewedUniProtEntry:false,proteinExistence:"",functionAnnotations:[],geneOntologyTerms:[],linkedPdbStructures:[],essentialityLiterature:[],humanHostSimilarity:{status:"not_assessed",reason:e instanceof Error?e.message:"Assessment failed."}},limitations:[],interpretation:e instanceof Error?e.message:"Assessment failed."});}finally{setBusy(null);}
  }
  async function estimateBatch(){
    if(!runId)return;setBusy("qsar");setQsar(null);
    try{const r=await fetch("/api/chemistry/qsar-batch-estimate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({runId})});const d=await r.json();if(!r.ok&&!d.predictedCount)throw new Error(d.error||"QSAR estimation failed.");setQsar(d);}catch(e){setQsar({status:"failed",error:e instanceof Error?e.message:"QSAR estimation failed."});}finally{setBusy(null);}
  }
  return <section className="mt-6 rounded-xl border border-violet-800 bg-slate-950/70 p-5 text-slate-100">
    <p className="text-xs font-semibold tracking-widest text-violet-300">SCIENTIFIC EVIDENCE & MOLECULAR PREDICTION</p>
    <h3 className="mt-1 text-lg font-semibold">Target validation and QSAR assessment</h3>
    <p className="mt-1 text-sm text-slate-400">Evidence triage for the selected target and exploratory ChEMBL analogue estimates for registered batch compounds.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" disabled={!targetId||busy!==null} onClick={()=>void validateTarget()} className="rounded bg-violet-800 px-3 py-2 text-xs font-semibold disabled:opacity-40">{busy==="target"?"Assessing evidence…":"Assess biological target"}</button>
      <button type="button" disabled={!runId||busy!==null} onClick={()=>void estimateBatch()} className="rounded border border-cyan-700 px-3 py-2 text-xs font-semibold disabled:opacity-40">{busy==="qsar"?"Estimating compounds…":"Run batch QSAR estimates"}</button>
    </div>
    {!targetId&&<p className="mt-2 text-xs text-amber-200">Select a saved target to assess its biological evidence.</p>}
    {assessment&&<div className="mt-4 rounded border border-slate-800 p-3">
      <div className="flex flex-wrap justify-between gap-2"><b>{assessment.evidence.proteinName||"Target evidence assessment"}</b><span className="text-xs">{assessment.assessment.assessment_status} · score {assessment.assessment.evidence_score}/100 · {assessment.assessment.confidence} confidence</span></div>
      <p className="mt-1 text-xs text-slate-400">{assessment.evidence.organism} · UniProt reviewed: {String(assessment.evidence.reviewedUniProtEntry)} · protein existence: {assessment.evidence.proteinExistence}</p>
      <p className="mt-2 text-xs text-slate-300">Function annotations: {assessment.evidence.functionAnnotations.length} · GO terms: {assessment.evidence.geneOntologyTerms.length} · linked PDB entries: {assessment.evidence.linkedPdbStructures.length} · literature records: {assessment.evidence.essentialityLiterature.length}</p>
      {assessment.evidence.essentialityLiterature.slice(0,5).map((x,i)=><p key={i} className="mt-1 text-xs"><a className="text-cyan-300 underline" href={x.url} target="_blank" rel="noreferrer">{x.title}</a> {x.year}</p>)}
      <p className="mt-2 text-xs text-amber-200">Human-proteome similarity: not assessed. {assessment.evidence.humanHostSimilarity.reason}</p>
      <p className="mt-2 text-xs text-slate-400">{assessment.interpretation}</p>
      <ul className="mt-2 list-disc pl-5 text-xs text-slate-500">{assessment.limitations.map((x,i)=><li key={i}>{x}</li>)}</ul>
    </div>}
    {qsar&&<div className="mt-4 rounded border border-slate-800 p-3">
      <b className="text-sm">QSAR estimate run: {qsar.status}</b>
      <p className="mt-1 text-xs text-slate-400">{qsar.predictedCount??0} estimates from {qsar.inputCount??0} compounds; {qsar.skippedCount??0} skipped.</p>
      {(qsar.details??[]).map((x,i)=><p key={i} className="mt-1 text-xs text-slate-300">{x.name}: {x.status}{x.pIC50!==undefined?" · analogue pIC50 "+x.pIC50.toFixed(2):x.error?" · "+x.error:""}</p>)}
      <p className="mt-2 text-xs text-amber-200">{qsar.notice??qsar.error??"No estimate should be interpreted as measured activity or validated QSAR output."}</p>
    </div>}
    <p className="mt-3 text-[11px] text-slate-500">Evidence scores summarize source coverage, not probability of druggability. QSAR estimates are analogue-based, may be target-unmatched, and do not establish pathogen activity. Laboratory validation remains necessary.</p>
  </section>;
}
