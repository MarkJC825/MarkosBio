"use client";
import { useEffect, useState } from "react";

type Assessment = {
  assessment: { id: string; assessment_status: string; evidence_score: number; confidence: string; assessed_at: string };
  evidence: { proteinName: string; organism: string; reviewedUniProtEntry: boolean; proteinExistence: string; functionAnnotations: string[]; geneOntologyTerms: Array<{id:string;term:string}>; linkedPdbStructures: string[]; essentialityLiterature: Array<{title:string;year:string;doi:string|null;pmid:string|null;url:string}>; humanHostSimilarity: {status:string;reason:string} };
  limitations: string[];
  interpretation: string;
};
type SimilarityResult = { task:string; status:string; hitCount?:number; topHits?:Array<{accession:string;identityPercent:number|null;queryCoveragePercent:number|null;evalue:number}>; interpretation?:string; limitations?:string[]; msa?:{status:string;summary?:{sequenceCount:number;alignedLength:number;queryCoveragePercent:number|null;meanColumnIdentityPercent:number|null;percentColumnsAtLeast70PercentIdentity:number|null};error?:string} };
export function OutbreakScientificAssessment({targetId}:{targetId:string;runId?:string}) {
  const [assessment,setAssessment]=useState<Assessment|null>(null);
  const [sequenceStatus,setSequenceStatus]=useState("Select a saved target to start automatic evidence and sequence assessment.");
  const [sequenceResults,setSequenceResults]=useState<SimilarityResult[]>([]);
  const [busy,setBusy]=useState(false);

  async function validateTarget(){
    const r=await fetch("/api/targets/validate-evidence",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({targetId})});
    const d=await r.json();if(!r.ok)throw new Error(d.error||"Target evidence assessment failed.");setAssessment(d);
  }
  async function runSequenceTask(task:"human_similarity"|"strain_conservation"){
    const submitted=await fetch("/api/targets/sequence-homology",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({targetId,task})});
    const job=await submitted.json();if(!submitted.ok)throw new Error(job.error||"Sequence-similarity job could not be submitted.");
    for(let attempt=0;attempt<18;attempt++){
      await new Promise(resolve=>window.setTimeout(resolve,10000));
      const params=new URLSearchParams({rid:job.rid,task,targetId});
      const response=await fetch("/api/targets/sequence-homology?"+params.toString(),{cache:"no-store"});
      const data=await response.json();if(!response.ok)throw new Error(data.error||"Sequence-similarity result retrieval failed.");
      if(data.status==="running")continue;
      if(data.ok&&data.result){const result=data.result as SimilarityResult;if(task==="strain_conservation"){const accessions=(result.topHits??[]).filter(hit=>Number.isFinite(hit.evalue)&&hit.evalue<=1e-5&&(hit.queryCoveragePercent??0)>=30).map(hit=>hit.accession).filter(Boolean);const submitted=await fetch("/api/targets/sequence-alignment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({targetId,accessions})});const alignmentJob=await submitted.json();if(!submitted.ok)throw new Error(alignmentJob.error||"Clustal Omega alignment could not be submitted.");let alignment:any=null;for(let poll=0;poll<18;poll++){await new Promise(resolve=>window.setTimeout(resolve,10000));const statusResponse=await fetch("/api/targets/sequence-alignment?"+new URLSearchParams({targetId,jobId:alignmentJob.jobId}),{cache:"no-store"});const statusData=await statusResponse.json();if(!statusResponse.ok)throw new Error(statusData.error||"Clustal Omega result retrieval failed.");if(statusData.status==="running")continue;alignment=statusData;break;}if(!alignment||alignment.status!=="completed")throw new Error("Clustal Omega is still running or did not complete.");result.msa={status:"completed",summary:alignment.summary};}return result;}
      throw new Error(data.message||"Sequence-similarity analysis did not complete.");
    }
    throw new Error("NCBI BLASTP is still running after three minutes. Retry the target sequence assessment.");
  }
  useEffect(()=>{
    if(!targetId)return;let active=true;
    void(async()=>{
      setBusy(true);setSequenceStatus("Automatically retrieving UniProt evidence and submitting human-host and pathogen-proteome BLASTP comparisons…");
      const outcomes=await Promise.allSettled([validateTarget(),runSequenceTask("human_similarity"),runSequenceTask("strain_conservation")]);
      if(!active)return;
      const names=["UniProt target evidence","Human-host BLASTP","Pathogen-proteome BLASTP"];
      const summaries=outcomes.map((outcome,index)=>outcome.status==="fulfilled"
        ? names[index]+": completed"
        : names[index]+": "+(outcome.reason instanceof Error?outcome.reason.message:"failed"));
      setSequenceResults(outcomes.flatMap(outcome=>outcome.status==="fulfilled"&&outcome.value?[outcome.value as SimilarityResult]:[]));
      setSequenceStatus(summaries.join(" · "));setBusy(false);
    })();
    return()=>{active=false};
  },[targetId]);

  return <section className="mt-6 space-y-3 text-slate-100">
    <article className="rounded-xl border border-violet-800 bg-slate-950/70 p-5">
      <p className="text-xs font-semibold tracking-widest text-violet-300">ACTION 1 · TARGET EVIDENCE</p>
      <h3 className="mt-1 text-base font-semibold">Automated Target Evidence & Sequence Assessment</h3>
      <p className="mt-1 text-sm text-slate-400">Target selection automatically triggers UniProt functional evidence retrieval and NCBI BLASTP comparisons against the human proteome and the registered pathogen taxonomy.</p>
      <p className="mt-3 text-xs text-cyan-200">{busy?"Running automatic evidence and sequence assessment…":sequenceStatus}</p>
      {sequenceResults.map((result,i)=><div key={result.task+i} className="mt-3 rounded border border-slate-800 p-3">
        <b className="text-xs">{result.task==="human_similarity"?"Human-host similarity": "Pathogen-proteome similarity"}</b>
        <p className="mt-1 text-xs text-slate-300">{result.hitCount??0} BLASTP hits returned.</p>
        {result.topHits?.slice(0,5).map((hit,j)=><p key={hit.accession+j} className="text-xs text-slate-400">{hit.accession} · {hit.identityPercent??"—"}% identity · {hit.queryCoveragePercent??"—"}% query coverage · E={hit.evalue}</p>)}
        {result.msa?.summary&&<p className="mt-2 text-xs text-emerald-200">Clustal Omega MSA: {result.msa.summary.sequenceCount} sequences · {result.msa.summary.alignedLength} aligned columns · {result.msa.summary.meanColumnIdentityPercent??"—"}% mean column identity · {result.msa.summary.percentColumnsAtLeast70PercentIdentity??"—"}% columns at least 70% identical · {result.msa.summary.queryCoveragePercent??"—"}% query coverage.</p>}
        {result.interpretation&&<p className="mt-1 text-xs text-slate-400">{result.interpretation}</p>}
        {result.limitations?.map((item,j)=><p key={j} className="mt-1 text-[11px] text-slate-500">{item}</p>)}
      </div>)}
      {assessment&&<div className="mt-4 overflow-x-auto rounded border border-slate-800 p-3">
        <div className="flex flex-wrap justify-between gap-2"><b>{assessment.evidence.proteinName||"Target evidence assessment"}</b><span className="text-xs">{assessment.assessment.assessment_status} · score {assessment.assessment.evidence_score}/100 · {assessment.assessment.confidence} confidence</span></div>
        <table className="mt-3 w-full text-left text-xs"><tbody>
          <tr className="border-t border-slate-800"><th className="p-2">Organism</th><td className="p-2">{assessment.evidence.organism}</td></tr>
          <tr className="border-t border-slate-800"><th className="p-2">UniProt reviewed</th><td className="p-2">{String(assessment.evidence.reviewedUniProtEntry)} · protein existence {assessment.evidence.proteinExistence}</td></tr>
          <tr className="border-t border-slate-800"><th className="p-2">Evidence coverage</th><td className="p-2">{assessment.evidence.functionAnnotations.length} function annotations · {assessment.evidence.geneOntologyTerms.length} GO terms · {assessment.evidence.linkedPdbStructures.length} PDB entries · {assessment.evidence.essentialityLiterature.length} literature records</td></tr>
          <tr className="border-t border-slate-800"><th className="p-2">Human host similarity</th><td className="p-2">{assessment.evidence.humanHostSimilarity.status}: {assessment.evidence.humanHostSimilarity.reason}</td></tr>
        </tbody></table>
        {assessment.evidence.essentialityLiterature.slice(0,5).map((x,i)=><p key={i} className="mt-2 text-xs"><a className="text-cyan-300 underline" href={x.url} target="_blank" rel="noreferrer">{x.title}</a> {x.year}</p>)}
        <p className="mt-2 text-xs text-slate-400">{assessment.interpretation}</p>
        <ul className="mt-2 list-disc pl-5 text-xs text-slate-500">{assessment.limitations.map((x,i)=><li key={i}>{x}</li>)}</ul>
      </div>}
    </article>
    <p className="mt-3 text-xs text-cyan-200">After docking, eligible ChEMBL analogue evidence is retrieved automatically, followed by candidate promotion and virtual assay design.</p>
    <p className="text-[11px] text-slate-500">BLASTP results are pairwise similarity evidence. Pathogen-proteome hits are passed to Clustal Omega for formal multiple-sequence alignment when sufficient homolog sequences are available; neither result proves selectivity. Evidence scores are not probabilities of druggability. QSAR estimates and simulated dose-response observations are computational hypotheses, not measured potency.</p>
  </section>;
}
