"use client";
import { Suspense } from "react";
import {useState} from "react";
import { CountermeasureWorkspaceFrame } from "@/components/countermeasure-workspace-frame";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {ArrowLeft,ClipboardCheck,AlertTriangle,Copy} from "lucide-react";
import "./docking.css";
type Config={schema:string;structureAccession:string;chain:string;ligandId:string;center:number[];size:number[];exhaustiveness:number;numModes:number;energyRange:number;scoringFunction:string;createdAt:string;executionStatus:string};
function DockingSetup(){
 const searchParams = useSearchParams();
 const targetId = searchParams.get("targetId") ?? "";
 const targetName = searchParams.get("targetName") ?? "";
 const structureAccession = searchParams.get("structureAccession") ?? "";
 const targetContext = targetId ? { targetId, targetName, structureAccession } : undefined;
 const [form,setForm]=useState({structureAccession:searchParams.get("structureAccession") ?? "",chain:"A",ligandId:"",cx:"0",cy:"0",cz:"0",sx:"20",sy:"20",sz:"20",exhaustiveness:"8",numModes:"9",energyRange:"3"});
 const [result,setResult]=useState<Config|null>(null),[errors,setErrors]=useState<string[]>([]),[busy,setBusy]=useState(false);
 const set=(k:keyof typeof form,v:string)=>setForm(p=>({...p,[k]:v}));
 async function validate(){setBusy(true);setErrors([]);setResult(null);try{const payload={structureAccession:form.structureAccession,chain:form.chain,ligandId:form.ligandId,center:[form.cx,form.cy,form.cz].map(Number),size:[form.sx,form.sy,form.sz].map(Number),exhaustiveness:Number(form.exhaustiveness),numModes:Number(form.numModes),energyRange:Number(form.energyRange)};const r=await fetch("/api/screening/docking-config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});const d=await r.json();if(!r.ok){setErrors(d.errors||[d.error||"Validation failed."]);return}setResult(d.configuration);setErrors(d.limitations)}catch{setErrors(["Could not validate configuration."])}finally{setBusy(false)}}
 function copy(){if(result)navigator.clipboard?.writeText(JSON.stringify(result,null,2))}
 const fields:[keyof typeof form,string,string][]=[["structureAccession","Structure accession / ID","e.g. 4Q6E or internal structure ID"],["chain","Chain identifier","e.g. A"],["ligandId","Ligand compound ID","Internal compound registry ID"],["cx","Grid centre X (Å)",""],["cy","Grid centre Y (Å)",""],["cz","Grid centre Z (Å)",""],["sx","Grid size X (Å)",""],["sy","Grid size Y (Å)",""],["sz","Grid size Z (Å)",""],["exhaustiveness","Exhaustiveness","8"],["numModes","Number of modes","9"],["energyRange","Energy range (kcal/mol)","3"]];
 return <CountermeasureWorkspaceFrame active="Molecular Docking & Screening" targetContext={targetContext}><main className="dock-page"><header><Link href="/screening"><ArrowLeft size={15}/> Screening workspace</Link><span>MARKOS BIO / DOCKING SETUP</span></header><section className="dock-hero"><small>COMPUTATIONAL WORKFLOW CONFIGURATION</small><h1>Docking configuration</h1><p>Prepare a structured AutoDock Vina run specification. This tool validates parameters and records provenance; it does not execute docking or prepare macromolecules and ligands.</p></section><section className="dock-panel"><h2>Execution engine</h2><p>Prepared receptor and ligand PDBQT files can be submitted to the separately hosted AutoDock Vina engine.</p><a href="/docking/run">Open docking execution workbench →</a></section>
  <section className="dock-panel"><h2>Receptor, ligand and search space</h2><div className="dock-grid">{fields.map(([key,label,placeholder])=><label key={key}>{label}<input value={form[key]} placeholder={placeholder} onChange={e=>set(key,e.target.value)}/></label>)}</div><div className="dock-actions"><span>Coordinates and box dimensions are in ångströms (Å).</span><button onClick={validate} disabled={busy}>{busy?"Validating…":"Validate run configuration"} <ClipboardCheck size={15}/></button></div></section>{errors.length>0&&<section className="dock-notes"><b><AlertTriangle size={16}/> {result?"Important limitations":"Please correct / review"}</b>{errors.map((e,i)=><p key={i}>{e}</p>)}</section>}{result&&<section className="dock-result"><div><b>Configuration validated</b><button onClick={copy}><Copy size={14}/> Copy JSON</button></div><pre>{JSON.stringify(result,null,2)}</pre></section>}<footer>CONFIGURATION VALIDATION ONLY · NOT A DOCKING RESULT</footer></main></CountermeasureWorkspaceFrame>
}
export default function DockingSetupPage(){ return <Suspense fallback={<div className="workspace-empty">Loading countermeasure workspace…</div>}><DockingSetup /></Suspense>; }
