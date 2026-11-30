"use client";
import { useState } from "react";\nimport { makeId,useDemo } from "@/components/demo-provider";
import Link from "next/link";
import { ArrowLeft, Atom, Copy, FlaskConical, LoaderCircle, ShieldAlert } from "lucide-react";

type ChemistryResult = {
 submitted_smiles:string;canonical_isomeric_smiles:string;canonical_smiles:string;inchi:string|null;inchikey:string|null;formula:string;
 descriptors:Record<string,number>;standardisation:{rdkit_version:string;standardisation_pipeline:string;warning:string};evidence_class:string;depiction_svg?:string;
};
const examples=[{label:"Ethanol",smiles:"CCO"},{label:"Aspirin",smiles:"CC(=O)Oc1ccccc1C(=O)O"},{label:"Caffeine",smiles:"Cn1c(=O)c2c(ncn2C)n(C)c1=O"}];
export default function MolecularWorkbench(){
 const [smiles,setSmiles]=useState("");const [result,setResult]=useState<ChemistryResult|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [savedMessage,setSavedMessage]=useState("");const {data,add}=useDemo();
 async function analyse(){setBusy(true);setError("");setResult(null);try{const response=await fetch("/api/chemistry/standardise",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({smiles,include_2d:true})});const payload=await response.json();if(!response.ok)throw new Error(payload.error||payload.detail||"Molecule processing failed.");setResult(payload);}catch(e){setError(e instanceof Error?e.message:"Unexpected processing error.");}finally{setBusy(false);}}
 function saveToWorkspace(){if(!result)return;const existing=data.compounds.find(c=>c.inchiKey&&c.inchiKey===result.inchikey);const compoundId=existing?.id||makeId();if(!existing){add("compounds",{id:compoundId,programmeId:"",name:result.formula+" · "+(result.inchikey||"molecule").slice(0,8),smiles:result.canonical_isomeric_smiles,inchiKey:result.inchikey||"",formula:result.formula,source:"manual",reference:"",evidenceStatus:"computational_hypothesis",notes:"Registered from RDKit molecular workbench. Descriptors are calculated, not experimental. "+result.standardisation.warning,createdAt:new Date().toISOString()});}add("molecularAnalyses",{id:makeId(),compoundId,submittedSmiles:result.submitted_smiles,canonicalSmiles:result.canonical_isomeric_smiles,inchikey:result.inchikey||"",inchi:result.inchi||"",formula:result.formula,descriptors:result.descriptors,rdkitVersion:result.standardisation.rdkit_version,pipeline:result.standardisation.standardisation_pipeline,createdAt:new Date().toISOString()});setSavedMessage(existing?"Analysis saved against the existing compound record.":"Compound and molecular analysis saved to this browser workspace.");}\n function copy(value:string){void navigator.clipboard?.writeText(value);}
 return <main className="min-h-screen bg-[#071016] text-[#e7eff0]">
  <header className="border-b border-[#203039] px-5 py-4 md:px-10"><div className="mx-auto flex max-w-6xl items-center justify-between"><Link href="/" className="flex items-center gap-3 text-sm text-[#aabcc2] hover:text-white"><ArrowLeft size={16}/> Discovery OS</Link><span className="text-[10px] tracking-[.2em] text-[#78b8b3]">MARKOS BIO · MOLECULAR INTELLIGENCE</span></div></header>
  <section className="mx-auto max-w-6xl px-5 py-10 md:px-10">
   <div className="mb-8"><div className="mb-3 flex items-center gap-2 text-xs tracking-[.16em] text-[#77b8b2]"><Atom size={15}/> CHEMINFORMATICS WORKBENCH</div><h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Molecular structure analysis</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-[#9aadb5]">Submit a SMILES representation for RDKit sanitisation, canonicalisation, molecular identifiers, calculated descriptors and a 2D structure depiction.</p></div>
   <div className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
    <section className="rounded-lg border border-[#263942] bg-[#0d1920] p-5">
     <label htmlFor="smiles" className="mb-2 block text-xs font-medium text-[#c2d1d5]">SMILES input</label>
     <textarea id="smiles" value={smiles} onChange={e=>setSmiles(e.target.value)} placeholder="Paste a SMILES string, for example CCO" rows={5} className="w-full resize-y rounded-md border border-[#344952] bg-[#081218] p-3 font-mono text-sm text-[#e5f1ef] outline-none focus:border-[#70b9b2]"/>
     <div className="mt-3 flex flex-wrap gap-2">{examples.map(x=><button key={x.label} onClick={()=>setSmiles(x.smiles)} className="rounded border border-[#344952] px-3 py-1.5 text-xs text-[#a9bec2] hover:border-[#70b9b2]">{x.label}</button>)}</div>
     <button onClick={analyse} disabled={!smiles.trim()||busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-md bg-[#a8d8ce] px-4 py-3 text-sm font-semibold text-[#09201f] disabled:cursor-not-allowed disabled:opacity-40">{busy?<LoaderCircle className="animate-spin" size={16}/>:<FlaskConical size={16}/>} {busy?"Analysing structure…":"Analyse molecule"}</button>
     {error&&<div role="alert" className="mt-4 flex gap-2 rounded border border-[#754d3f] bg-[#281b18] p-3 text-xs leading-5 text-[#f0b8a3]"><ShieldAlert size={16} className="mt-0.5 shrink-0"/>{error}</div>}
    </section>
    <section className="rounded-lg border border-[#263942] bg-[#0d1920] p-5">
     <div className="mb-4 text-xs tracking-[.14em] text-[#8ba7ae]">ANALYSIS OUTPUT</div>
     {!result?<div className="flex min-h-64 flex-col items-center justify-center text-center"><Atom size={32} className="mb-3 text-[#45636b]"/><b className="text-sm font-medium text-[#bdcbce]">No structure analysed</b><p className="mt-2 max-w-xs text-xs leading-5 text-[#81969e]">Submit a SMILES string. The service will return a reproducible molecular representation and calculated descriptors.</p></div>:<div className="space-y-4">
      <div className="flex items-center justify-between"><span className="text-xs text-[#8ea6ad]">Molecular formula</span><b className="font-mono text-lg">{result.formula}</b></div>
      {result.depiction_svg&&<div className="rounded bg-white p-2"><img src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(result.depiction_svg)} alt="RDKit-generated two-dimensional molecular structure" className="mx-auto max-h-64 w-full object-contain"/></div>}
      <div className="space-y-2">{[["Canonical isomeric SMILES",result.canonical_isomeric_smiles],["InChIKey",result.inchikey||"Unavailable"],["InChI",result.inchi||"Unavailable"]].map(([label,value])=><div key={label} className="rounded border border-[#293b43] p-3"><div className="mb-1 flex items-center justify-between text-[10px] text-[#89a2aa]"><span>{label}</span><button onClick={()=>copy(value)} aria-label={"Copy "+label}><Copy size={13}/></button></div><code className="break-all text-[11px] text-[#d0dedf]">{value}</code></div>)}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{Object.entries(result.descriptors).map(([key,value])=><div key={key} className="rounded border border-[#293b43] p-3"><div className="text-[10px] text-[#8ba3aa]">{key.replaceAll("_"," ")}</div><div className="mt-1 font-mono text-sm text-[#d8e7e5]">{value}</div></div>)}</div>
      <p className="text-[10px] text-[#81989e]">RDKit {result.standardisation.rdkit_version} · {result.standardisation.standardisation_pipeline}</p>\n      <button onClick={saveToWorkspace} className="w-full rounded-md border border-[#6da69e] px-4 py-2.5 text-xs font-semibold text-[#a8d8ce] hover:bg-[#132b2b]">Save compound and analysis to workspace</button>{savedMessage&&<p role="status" className="text-xs text-[#9fd2b8]">{savedMessage} <Link href="/compounds" className="underline">Open compound registry</Link></p>}
     </div>}
    </section>
   </div>
   <div className="mt-6 rounded-lg border border-[#584b32] bg-[#211d15] p-4 text-xs leading-5 text-[#d5c7a6]"><b>Scientific interpretation:</b> descriptors are calculated properties, not measured experimental data. Structural similarity does not establish biological activity, safety, efficacy or patent novelty. The current pipeline does not perform salt stripping, tautomer normalisation, charge normalisation or stereochemical resolution.</div>
  </section>
 </main>;
}
