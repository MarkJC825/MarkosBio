"use client";
import {useCallback,useEffect,useState} from "react";
import {WorkspaceShell} from "@/components/workspace-modules";
import {useActiveWorkspace} from "@/components/active-workspace-context";
import {listDiseaseInvestigations} from "@/app/actions/disease-investigations";

type Antigen=Record<string,any>;
type SavedAntigen=Record<string,any>;
export default function VaccinesPage(){
 const {activeProgrammeId,activeInvestigationId,hydrated}=useActiveWorkspace();
 const [pathogen,setPathogen]=useState("");
 const [kind,setKind]=useState("virus");
 const [investigationContext,setInvestigationContext]=useState<{name:string;disease:string;pathogen:string|null;pathogen_type:string|null}|null>(null);
 const [contextNotice,setContextNotice]=useState("");
 const programmeId=activeProgrammeId;
 const [items,setItems]=useState<Antigen[]>([]);
 const [saved,setSaved]=useState<SavedAntigen[]>([]);
 const [assessmentState,setAssessmentState]=useState<Record<string,any>>({});
 const [busy,setBusy]=useState(false);
 const [registering,setRegistering]=useState("");
 const [refreshing,setRefreshing]=useState<Record<string,boolean>>({});
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 const loadSaved=useCallback(async()=>{
  const response=await fetch("/api/vaccines/sequence-assessment",{cache:"no-store"});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Could not load saved antigens.");
  setSaved(result.records||[]);
 },[]);

 useEffect(()=>{void loadSaved().catch(e=>setError(e instanceof Error?e.message:"Could not load saved antigens."));},[loadSaved]);

 useEffect(()=>{if(hydrated&&!activeProgrammeId)setError("Select the research programme in the top bar before registering an antigen.");else if(activeProgrammeId)setError(old=>old.includes("Select the research programme")?"":old);},[activeProgrammeId,hydrated]);

 useEffect(()=>{let live=true;if(!hydrated)return;if(!activeInvestigationId){setInvestigationContext(null);setContextNotice("No active disease investigation selected. Choose one in Disease Intelligence or enter the pathogen details manually.");return;}void listDiseaseInvestigations(activeProgrammeId||undefined).then(result=>{if(!live)return;if(!result.ok){setContextNotice(result.message??"Could not load the active investigation.");return;}const record=result.records.find((item:Record<string,any>)=>item.id===activeInvestigationId);if(!record){setInvestigationContext(null);setContextNotice("The active investigation is not linked to the selected programme. Review programme and investigation context.");return;}setInvestigationContext({name:String(record.name??""),disease:String(record.disease??""),pathogen:record.pathogen?String(record.pathogen):null,pathogen_type:record.pathogen_type?String(record.pathogen_type):null});if(record.pathogen)setPathogen(String(record.pathogen));const allowed=["virus","bacterium","parasite","fungus"];if(allowed.includes(String(record.pathogen_type)))setKind(String(record.pathogen_type));setContextNotice("Investigation context loaded from the active workspace. Confirm pathogen details before discovery.");}).catch(()=>{if(live)setContextNotice("Could not load investigation context. Enter pathogen details manually.");});return()=>{live=false};},[activeProgrammeId,activeInvestigationId,hydrated]);

 useEffect(()=>{
  const pending=saved.filter(record=>{
   const state=assessmentState[String(record.id)]||record.antigen_analysis?.sequenceSimilarityAssessment||{};
   return ["queued","running"].includes(String(state.human?.status))||["queued","running"].includes(String(state.conservation?.status))||["queued","running"].includes(String(state.conservation?.msa?.status));
  });
  if(!pending.length)return;
  const timer=window.setInterval(()=>{
   for(const record of pending){
    const id=String(record.id);
    void fetch("/api/vaccines/sequence-assessment?recordId="+encodeURIComponent(id),{cache:"no-store"})
     .then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error||"Assessment polling failed");setAssessmentState(old=>({...old,[id]:result.assessment}));})
     .catch(e=>setError(e instanceof Error?e.message:"Could not refresh sequence assessment."));
   }
  },12000);
  return()=>window.clearInterval(timer);
 },[saved,assessmentState]);

 async function discover(){
  setBusy(true);setError("");setNotice("");setItems([]);
  try{
   const response=await fetch("/api/vaccines/discover-antigens",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({pathogenName:pathogen,pathogenType:kind})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||"Antigen discovery failed.");
   setItems(result.candidates||[]);
   setNotice("Retrieved "+(result.candidateCount||0)+" antigen hypotheses from UniProtKB. Surface and epitope scores are triage estimates, not validated vaccine properties.");
  }catch(e){setError(e instanceof Error?e.message:"Antigen discovery failed.");}
  finally{setBusy(false);}
 }

 async function register(antigen:Antigen){
  if(!programmeId.trim()){setError("Select the research programme in the top bar before registering an antigen.");return;}
  setRegistering(String(antigen.accession));setError("");setNotice("");
  try{
   const response=await fetch("/api/vaccines/discover-antigens",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...antigen,programmeId,diseaseInvestigationId:activeInvestigationId||null,accession:antigen.accession,name:antigen.name,sequence:antigen.sequence,taxonId:antigen.taxonId})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||"Candidate registration failed.");
   const id=String(result.record.id);
   setSaved(old=>[result.record,...old.filter(record=>String(record.id)!==id)]);
   setAssessmentState(old=>({...old,[id]:{human:{status:"queued"},conservation:{status:"queued"}}}));
   setNotice("Registered "+antigen.name+". Submitting human-proteome and pathogen-homology searches.");
   const start=await fetch("/api/vaccines/sequence-assessment",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({recordId:id})});
   const started=await start.json();
   if(!start.ok)throw new Error(started.error||"The antigen was saved, but sequence assessment could not start.");
   setAssessmentState(old=>({...old,[id]:started.assessment}));
   await loadSaved();
  }catch(e){setError(e instanceof Error?e.message:"Registration or sequence assessment failed.");}
  finally{setRegistering("");}
 }

 async function refreshAssessment(id:string){
  setRefreshing(old=>({...old,[id]:true}));setError("");
  try{
   const response=await fetch("/api/vaccines/sequence-assessment?recordId="+encodeURIComponent(id),{cache:"no-store"});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||"Could not refresh sequence assessment.");
   setAssessmentState(old=>({...old,[id]:result.assessment}));
   await loadSaved();
  }catch(e){setError(e instanceof Error?e.message:"Could not refresh sequence assessment.");}
  finally{setRefreshing(old=>({...old,[id]:false}));}
 }

 return <WorkspaceShell active="Vaccine & Immunoinformatics Studio" dataMode="supabase">
  <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
   <header><p className="text-sm font-semibold uppercase tracking-wide text-teal-700">Reverse vaccinology</p><h1 className="text-3xl font-bold">Antigen discovery and prioritisation</h1><p className="mt-2 max-w-3xl text-sm text-gray-600">Retrieve pathogen proteins from UniProtKB, prioritise surface-associated proteins, inspect structural references and generate heuristic B-cell region hypotheses. Similarity analysis is computational evidence, not an immunological safety verdict.</p></header>
   <section className="grid gap-4 rounded-xl border p-5 md:grid-cols-2">
    <label className="space-y-1 text-sm">Pathogen name<input className="w-full rounded border p-2" value={pathogen} onChange={e=>setPathogen(e.target.value)} placeholder="e.g. Plasmodium falciparum"/></label>
    <label className="space-y-1 text-sm">Pathogen type<select className="w-full rounded border p-2" value={kind} onChange={e=>setKind(e.target.value)}><option value="virus">Virus</option><option value="bacterium">Bacterium</option><option value="parasite">Parasite</option><option value="fungus">Fungus</option></select></label>
    <div className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-semibold text-slate-700">Active research programme</p><p className="mt-1 text-slate-600">{programmeId?"Linked automatically from the top-bar programme selector.":"No programme selected. Choose one in the top bar."}</p></div>\n    <div className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-semibold text-slate-700">Active disease investigation</p><p className="mt-1 text-slate-600">{investigationContext?investigationContext.name+" · "+investigationContext.disease:"No investigation context loaded. Pathogen details can be entered manually."}</p><p className="mt-1 text-xs text-slate-500">{contextNotice}</p></div>
    <div className="md:col-span-3"><button disabled={busy||!pathogen.trim()} onClick={discover} className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy?"Discovering…":"Discover antigen candidates"}</button></div>
   </section>
   {error&&<p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
   {notice&&<p role="status" className="rounded border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{notice}</p>}
   <section className="space-y-4"><h2 className="text-xl font-semibold">Discovered antigen hypotheses</h2>
    {items.length===0?<p className="text-sm text-gray-500">No discovery results loaded. Enter a pathogen and run discovery.</p>:items.map(antigen=><article key={antigen.accession} className="space-y-3 rounded-xl border p-5">
     <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">{antigen.name}</h3><p className="text-xs text-gray-500">{antigen.accession} · {antigen.organism} · Taxonomy {antigen.taxonId||"not available"} · {antigen.sequenceLength} aa</p></div><div className="text-right"><p className="text-2xl font-bold tabular-nums">{antigen.prioritisationScore}/100</p><p className="text-xs text-gray-500">Triage score, not protection score</p></div></div>
     <p className="text-sm"><b>Surface annotation score:</b> {antigen.surfaceAccessibilityScore}/100 · <b>Location:</b> {antigen.subcellularLocation||"No location annotation"}</p>
     <p className="text-sm"><b>Structure references:</b> {antigen.pdbStructures?.length||0} PDB · {antigen.alphafoldStructures?.length||0} AlphaFold</p>
     <p className="text-sm"><b>Heuristic B-cell windows:</b> {antigen.bCellEpitopeCandidates?.length||0} · <b>Conservation:</b> pending registration · <b>Human similarity:</b> pending registration · <b>T-cell:</b> not run</p>
     <div className="flex flex-wrap gap-3 text-sm">{(antigen.pdbStructures||[]).slice(0,3).map((p:any)=><a className="text-blue-700 underline" key={p.id} href={"https://www.rcsb.org/structure/"+p.id} target="_blank" rel="noreferrer">PDB {p.id}</a>)}{(antigen.alphafoldStructures||[]).slice(0,2).map((p:any)=><a className="text-blue-700 underline" key={p.id} href={p.url} target="_blank" rel="noreferrer">AlphaFold {p.id}</a>)}</div>
     <button disabled={Boolean(registering)||!programmeId} onClick={()=>register(antigen)} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">{registering===String(antigen.accession)?"Registering & assessing…":"Register & assess sequence"}</button>
    </article>)}
   </section>
   <section className="space-y-4"><div><h2 className="text-xl font-semibold">Saved antigen candidates & sequence assessments</h2><p className="text-sm text-gray-500">Results are scoped to your active organisation. Refresh or wait while NCBI BLAST jobs complete.</p></div>
    {saved.length===0?<p className="rounded-xl border p-4 text-sm text-gray-500">No saved antigen candidates in this workspace yet.</p>:saved.map(record=>{
     const state=assessmentState[String(record.id)]||record.antigen_analysis?.sequenceSimilarityAssessment||{};
     const human=state.human||record.host_safety_assessment||{};
     const conservation=state.conservation||record.conservation_assessment||{};
     const hitLabel=(hit:any)=>hit?hit.title+" · "+hit.identityPercent+"% identity · "+hit.queryCoveragePercent+"% query coverage":"No completed hit result";
     const coverage=conservation.result?.alignmentConservation;const msa=conservation.msa;const msaSummary=msa?.summary;
     return <article key={record.id} className="space-y-3 rounded-xl border p-4">
      <div><h3 className="font-semibold">{record.antigen_name} · {record.sequence_accession}</h3><p className="text-xs text-gray-500">{record.organism||"Organism unavailable"} · {record.programme_id}</p></div>
      <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-slate-600">Human proteome similarity</p><p className="text-sm font-semibold">{human.status||"not assessed"}</p><p className="mt-1 text-xs">{hitLabel(human.bestHit)}</p></div><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-slate-600">Pathogen sequence conservation</p><p className="text-sm font-semibold">{conservation.status||"not assessed"}</p><p className="mt-1 text-xs">{hitLabel(conservation.bestHit)}</p>{msaSummary&&<p className="mt-1 text-xs">Clustal Omega MSA: {msaSummary.sequenceCount} sequences · {msaSummary.alignedLength} columns · mean identity {msaSummary.meanColumnIdentityPercent}% · query coverage {msaSummary.queryCoveragePercent}% · ≥70% conserved columns {msaSummary.percentColumnsAtLeast70PercentIdentity}%.</p>}{msa&&<p className="mt-1 text-xs">MSA status: {msa.status}{msa.error?" · "+msa.error:""}</p>}{coverage&&!msaSummary&&<p className="mt-1 text-xs">BLAST alignment coverage: {coverage.positionsCovered}/{coverage.sequenceLength}; ≥70% identity at {coverage.percentCoveredPositionsAtLeast70Identity??"—"}% of covered positions.</p>}{msa?.alignmentText&&<details className="mt-2"><summary className="cursor-pointer text-xs font-semibold">View Clustal Omega alignment</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre text-[10px]">{msa.alignmentText}</pre></details>}</div></div>
      <button type="button" disabled={Boolean(refreshing[String(record.id)])} onClick={()=>refreshAssessment(String(record.id))} className="rounded border px-3 py-2 text-xs">{refreshing[String(record.id)]?"Refreshing…":"Refresh sequence assessment"}</button>
      <p className="text-[11px] text-gray-500">BLAST similarity does not establish cross-reactivity or autoimmune risk. Pathogen conservation uses taxonomy-filtered homolog retrieval and Clustal Omega MSA when sufficient homologs are available. It remains limited by database sampling and is not conserved-epitope validation.</p>
     </article>;
    })}
   </section>
  </main>
 </WorkspaceShell>;
}
