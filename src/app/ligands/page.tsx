"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import "./ligands.css";
import { CountermeasureWorkspaceFrame } from "@/components/countermeasure-workspace-frame";
import { useActiveWorkspace } from "@/components/active-workspace-context";
import { runRegistryLigandAnalysis, listSavedLigandAnalyses } from "@/app/molecules/actions";
import { ArrowLeft, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, FlaskConical, LoaderCircle } from "lucide-react";
import "./ligands.css";

type RunResult = {
  runId: string; totalCompounds: number; standardisedCount: number; invalidCount: number;
  missingStructureCount: number; similarPairs: number; similarityThreshold: number;
  rdkitVersion: string; results: Array<{id:string;name:string;status:string;formula:string|null;inchikey:string|null;similarityMatches:number;warnings:string[]}>;
};
function LigandWorkbench() {
  const searchParams = useSearchParams();
  const { activeProgrammeId, activeInvestigationId, activeTargetId } = useActiveWorkspace();
  const targetId = searchParams.get("targetId") ?? activeTargetId ?? "";
  const targetName = searchParams.get("targetName") ?? "";
  const structureAccession = searchParams.get("structureAccession") ?? "";
  const targetContext = targetId ? { targetId, targetName, structureAccession } : undefined;
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [run,setRun] = useState<RunResult|null>(null);
  const [savedRecords,setSavedRecords] = useState<any[]>([]);
  const [showAll,setShowAll] = useState(false);
  const [showAllSaved,setShowAllSaved] = useState(false);

  async function refreshSaved() {
    const response = await listSavedLigandAnalyses();
    if (response.ok) setSavedRecords(response.records.filter((record:any)=>record.programme_id===activeProgrammeId));
  }
  useEffect(()=>{ let live=true; if(activeProgrammeId){ void listSavedLigandAnalyses().then(response=>{if(live&&response.ok)setSavedRecords(response.records.filter((record:any)=>record.programme_id===activeProgrammeId));}); } else setSavedRecords([]); return ()=>{live=false;}; },[activeProgrammeId]);

  async function analyseRegistry() {
    setBusy(true);setError("");setNotice("");setRun(null);setShowAll(false);
    try {
      const response = await runRegistryLigandAnalysis(activeProgrammeId,activeInvestigationId || undefined);
      if(!response.ok) throw new Error(response.error);
      setRun(response as RunResult);
      setNotice("Analysis and provenance records saved to the MARKOS BIO database.");
      await refreshSaved();
    } catch(e) { setError(e instanceof Error?e.message:"Registry-wide ligand analysis failed."); }
    finally { setBusy(false); }
  }

  const displayed = run ? (showAll ? run.results : run.results.slice(0,3)) : [];
  return <CountermeasureWorkspaceFrame active="Ligand & Similarity Workbench" targetContext={targetContext}>
    <main className="ligand-page">
      <header><Link href="/compounds"><ArrowLeft size={15}/> Compound registry</Link><span>MARKOS BIO / LIGAND INTELLIGENCE</span></header>
      <section className="ligand-hero">
        <small>CHEMINFORMATICS · REGISTRY-WIDE ANALYSIS</small>
        <h1>Ligand & similarity workbench</h1>
        <p>Automatically analyse compounds already saved in the active research programme. No manual SMILES entry or re-upload is required.</p>
      </section>
      <section className="ligand-panel">
        <div className="ligand-result-head"><h2>Automatic compound analysis</h2><span>RDKit · authenticated service</span></div>
        <p>This workflow reads the programme's real compound records, validates each available molecular structure, computes canonical identifiers and descriptors, calculates Morgan fingerprints, compares compounds pairwise and stores the complete analysis provenance.</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Source records and source references remain unchanged.</li>
          <li>Compounds without usable structures are retained and flagged for review.</li>
          <li>Similarity is a chemical relationship signal, not proof of target binding or disease activity.</li>
          <li>All computed records are saved with RDKit version, input hash, programme and investigation context.</li>
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button disabled={busy||!activeProgrammeId} onClick={()=>void analyseRegistry()}>
            {busy?<LoaderCircle size={15} className="animate-spin"/>:<FlaskConical size={15}/>}
            {busy?"Analysing registry compounds…":"Analyse all programme compounds"}
          </button>
          {!activeProgrammeId&&<span className="text-sm text-amber-300">Select an active research programme to begin.</span>}
        </div>
        {error&&<p role="alert" className="ligand-error"><AlertTriangle size={15}/>{error}</p>}
        {notice&&<p role="status" className="text-sm text-emerald-300"><CheckCircle2 size={15} className="inline mr-2"/>{notice}</p>}
      </section>

      {run&&<section className="ligand-result">
        <div className="ligand-result-head"><h2>Completed registry analysis</h2><span>RDKit {run.rdkitVersion}</span></div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="ligand-descriptor-card"><small>Registry compounds</small><b>{run.totalCompounds}</b></div>
          <div className="ligand-descriptor-card"><small>Structures standardised</small><b>{run.standardisedCount}</b></div>
          <div className="ligand-descriptor-card"><small>Similar compound pairs</small><b>{run.similarPairs}</b></div>
          <div className="ligand-descriptor-card"><small>Needs structure review</small><b>{run.invalidCount+run.missingStructureCount}</b></div>
        </div>
        <p className="ligand-hash">Morgan fingerprints · radius 2 · 2048 bits · Tanimoto threshold {Math.round(run.similarityThreshold*100)}% · Run {run.runId}</p>
        <h3>Compound analysis records</h3>
        <div className="space-y-2">
          {displayed.map(record=><article key={record.id} className="ligand-code">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>{record.name}</strong><span className="text-xs">{record.status==="valid"||record.status==="duplicate"?"Standardised":record.status==="invalid"?"Invalid structure":"Review required"}</span></div>
            <p>{record.formula||"Molecular formula unavailable"} · {record.inchikey||"InChIKey unavailable"}</p>
            <p>{record.similarityMatches} structurally similar compound(s) above threshold.</p>
            {record.warnings.map((warning:string,index:number)=><p key={index} className="text-amber-300">{warning}</p>)}
          </article>)}
        </div>
        {run.results.length>3&&<div className="flex justify-center py-3"><button type="button" className="copy-button" onClick={()=>setShowAll(value=>!value)} aria-expanded={showAll}>{showAll?<ChevronUp size={14}/>:<ChevronDown size={14}/>} {showAll?"Show fewer compounds":"Show all "+run.results.length+" compounds"}</button></div>}
        <p className="text-xs text-slate-400">Similarity results are persisted per compound in the analysis provenance, including every pair above the configured threshold. No compound is removed because its similarity score is low.</p>
        <Link className="inline-flex items-center gap-2 underline" href={activeTargetId?"/docking?targetId="+encodeURIComponent(activeTargetId):"/docking"}>Continue to Molecular Docking & Screening →</Link>
      </section>}

      <section className="ligand-panel">
        <h2>Previously saved molecular analyses</h2>
        <p>Immutable analysis records from the active programme.</p>
        {savedRecords.length===0?<p>No registry-wide analysis records are saved for this programme yet.</p>:<><div className="space-y-2">{(showAllSaved?savedRecords:savedRecords.slice(0,3)).map((record:any)=><article key={record.id} className="ligand-code"><strong>{record.molecular_formula||"Molecular record"} · {record.inchikey||record.compound_id}</strong><p>{new Date(record.created_at).toLocaleString()} · RDKit {record.rdkit_version}</p><p>{record.analysis_status} · {record.artifact_manifest?.similarity?.match_count??0} similarity matches</p></article>)}</div>{savedRecords.length>3&&<div className="flex justify-center py-3"><button type="button" className="copy-button" onClick={()=>setShowAllSaved(value=>!value)} aria-expanded={showAllSaved}>{showAllSaved?<ChevronUp size={14}/>:<ChevronDown size={14}/>} {showAllSaved?"Show fewer saved analyses":"Show all "+savedRecords.length+" saved analyses"}</button></div>}</>}
      </section>
    </main>
  </CountermeasureWorkspaceFrame>;
}
export default function LigandWorkbenchPage(){return <Suspense fallback={<div className="workspace-empty">Loading ligand workbench…</div>}><LigandWorkbench/></Suspense>;}
