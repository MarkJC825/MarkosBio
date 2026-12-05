"use client";
import { Suspense } from "react";
import "./run.css";
import { CountermeasureWorkspaceFrame } from "@/components/countermeasure-workspace-frame";
import { useSearchParams } from "next/navigation";
import {useState} from "react";
import Link from "next/link";
import {ArrowLeft,Play,AlertTriangle,Copy} from "lucide-react";
import "./run.css";
type Result={status:string;engine:string;engine_version:string;runtime_seconds:number;inputs:{receptor_sha256:string;ligand_sha256:string};parameters:Record<string,unknown>;energies:unknown;poses_pdbqt:string;interpretation:string[]};
function DockingRun(){
 const searchParams = useSearchParams();
 const targetId = searchParams.get("targetId") ?? "";
 const targetName = searchParams.get("targetName") ?? "";
 const structureAccession = searchParams.get("structureAccession") ?? "";
 const targetContext = targetId ? { targetId, targetName, structureAccession } : undefined;
 const [receptor,setReceptor]=useState(""),[ligand,setLigand]=useState("");
 const [center,setCenter]=useState("0,0,0"),[size,setSize]=useState("20,20,20");
 const [exhaustiveness,setExhaustiveness]=useState("8"),[modes,setModes]=useState("9"),[seed,setSeed]=useState("2026");
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function run(){setBusy(true);setError("");setResult(null);try{
  const vec=(s:string)=>s.split(",").map(x=>Number(x.trim()));
  const r=await fetch("/api/screening/dock",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({receptor_pdbqt:receptor,ligand_pdbqt:ligand,center:vec(center),size:vec(size),exhaustiveness:Number(exhaustiveness),num_modes:Number(modes),seed:Number(seed)})});
  const d=await r.json();if(!r.ok)throw new Error(d.detail||d.error||"Docking failed.");setResult(d);
 }catch(e){setError(e instanceof Error?e.message:"Docking could not be completed.")}finally{setBusy(false)}}
 return <CountermeasureWorkspaceFrame active="Molecular Docking & Screening" targetContext={targetContext}><main className="dockrun"><header><Link href="/docking"><ArrowLeft size={15}/> Docking configuration</Link><span>MARKOS BIO / VINA EXECUTION</span></header><section className="hero"><small>COMPUTATIONAL EXECUTION · DEVELOPMENT</small><h1>Run a docking job</h1><p>Submit prepared receptor and ligand PDBQT inputs to the separately hosted AutoDock Vina engine. This endpoint is synchronous and intended for short development runs only.</p></section><section className="panel"><label>Prepared receptor · PDBQT<textarea value={receptor} onChange={e=>setReceptor(e.target.value)} spellCheck={false} placeholder="Paste prepared receptor PDBQT records"/></label><label>Prepared ligand · PDBQT<textarea value={ligand} onChange={e=>setLigand(e.target.value)} spellCheck={false} placeholder="Paste prepared ligand PDBQT records"/></label><div className="grid">{[["Grid centre X,Y,Z (Å)",center,setCenter],["Grid size X,Y,Z (Å)",size,setSize],["Exhaustiveness",exhaustiveness,setExhaustiveness],["Output modes",modes,setModes],["Random seed",seed,setSeed]].map(([label,value,setter])=><label key={label as string}>{label as string}<input value={value as string} onChange={e=>(setter as (v:string)=>void)(e.target.value)}/></label>)}</div><button disabled={busy||!receptor.trim()||!ligand.trim()} onClick={run}><Play size={15}/>{busy?"Running Vina…":"Execute docking"}</button></section>{error&&<section className="error"><AlertTriangle size={17}/>{error}</section>}{result&&<section className="result"><h2>Docking execution completed</h2><p>{result.engine} · {result.engine_version} · {result.runtime_seconds}s</p><h3>Input fingerprints</h3><code>Receptor SHA-256: {result.inputs.receptor_sha256}</code><code>Ligand SHA-256: {result.inputs.ligand_sha256}</code><h3>Energy output</h3><pre>{JSON.stringify(result.energies,null,2)}</pre><h3>Docked poses · PDBQT</h3><button onClick={()=>navigator.clipboard?.writeText(result.poses_pdbqt)}><Copy size={14}/> Copy poses</button><pre>{result.poses_pdbqt}</pre><h3>Interpretation limits</h3>{result.interpretation.map(x=><p key={x}>{x}</p>)}</section>}<footer>VINA SCORES ARE COMPUTATIONAL ESTIMATES, NOT EXPERIMENTAL AFFINITIES</footer></main></CountermeasureWorkspaceFrame>
}
export default function DockingRunPage(){ return <Suspense fallback={<div className="workspace-empty">Loading countermeasure workspace…</div>}><DockingRun /></Suspense>; }
