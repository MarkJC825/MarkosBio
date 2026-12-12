"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useActiveWorkspace } from "@/components/active-workspace-context";
import { WorkspaceShell } from "@/components/workspace-modules";
import { buildPathogenWorkflowPlan } from "@/lib/pathogen-workflows.mjs";
import { ArrowRight, Atom, BookOpen, CheckCircle2, ChevronRight, CircleDot, Dna, FileCheck2, FlaskConical, LoaderCircle, Microscope, Search, ShieldCheck, Sparkles, Target, Workflow } from "lucide-react";

type Taxon = { taxId:number; scientificName:string; rank:string; organismGroup:string; lineage:string[]; sourceUrl:string };
type Resolution = { status:string; taxon?:Taxon; candidates?:Taxon[]; persistence?:string; organismContext?:{id:string;resolution_status:string}; message?:string; error?:string; limitations?:string[] };
type CapabilityResponse = { profile?:{profile_key:string;version:string;supported_domains?:string[];limitations?:string[]}|null; domains?:string[]; notConfiguredDomains?:string[]; caveat?:string; message?:string };

const organismOptions = [
  {key:"virus",label:"Virus",examples:"e.g. Bundibugyo virus, dengue virus, HIV-1"},
  {key:"bacterium",label:"Bacterium",examples:"e.g. Mycobacterium tuberculosis, Klebsiella pneumoniae"},
  {key:"protozoan",label:"Protozoan",examples:"e.g. Plasmodium falciparum, Trypanosoma brucei"},
  {key:"fungus",label:"Fungus",examples:"e.g. Cryptococcus neoformans, Candida auris"},
  {key:"helminth",label:"Helminth",examples:"e.g. Schistosoma mansoni, Ascaris lumbricoides"},
  {key:"archaeon",label:"Archaeon",examples:"Archaeal organism or taxonomic ID"},
  {key:"other",label:"Other / unresolved",examples:"Any other taxon"}
];
const objectives = [
  ["outbreak_intelligence","Outbreak and pathogen intelligence"],
  ["target_discovery","Identify and assess biological targets"],
  ["therapeutic_discovery","Discover or prioritise therapeutics"],
  ["drug_repurposing","Repurpose existing drugs"],
  ["vaccine_research","Vaccine and antigen research"],
  ["diagnostic_research","Diagnostics and biomarker research"],
  ["mechanism_research","Understand biological mechanisms"],
  ["general_research","General pathogen research"]
] as const;
const tracks = [
  {key:"A",title:"Biological intelligence",description:"Resolve the organism, retrieve relevant evidence and assess biological targets.",icon:Dna,items:["Taxonomy, strain and isolate context","Genome, sequence, protein and structure retrieval","Organism-appropriate target assessment","Conservation, host selectivity and other relevant checks"]},
  {key:"B",title:"Countermeasure discovery",description:"Choose a modality and prioritise candidates using methods appropriate to the target and evidence.",icon:Atom,items:["Small molecules and drug repurposing","Vaccines, antigens and immunoinformatics","Biologics, peptides and diagnostics","Phenotypic approaches where target-based methods are unsuitable"]},
  {key:"C",title:"Evidence, decisions and reporting",description:"Connect results to candidate dossiers and preserve a reviewable scientific record.",icon:FileCheck2,items:["Automated evidence and dossier assembly","Predicted, literature, simulated and measured evidence separation","Human scientific review and ratification","Immutable snapshots, audit history and PDF reports"]}
] as const;

export function ResearchJourney() {
  const { activeProgrammeId } = useActiveWorkspace();
  const [query,setQuery] = useState("");
  const [strain,setStrain] = useState("");
  const [isolate,setIsolate] = useState("");
  const [objective,setObjective] = useState<string>("outbreak_intelligence");
  const [resolution,setResolution] = useState<Resolution|null>(null);
  const [capability,setCapability] = useState<CapabilityResponse|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const plan = useMemo(() => resolution?.taxon ? buildPathogenWorkflowPlan(resolution.taxon.organismGroup,{objective,supportedDomains:capability?.profile?.supported_domains??[]}) : null,[resolution,objective,capability]);

  async function resolveTaxon(payload:Record<string,unknown>) {
    setBusy(true);setError("");setCapability(null);
    try {
      const response = await fetch("/api/organisms/resolve",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...payload,strain,isolate})});
      const data = await response.json() as Resolution;
      if(!response.ok) throw new Error(data.error??data.message??"Organism resolution failed.");
      setResolution(data);
      if(data.taxon) {
        const profileResponse = await fetch("/api/organisms/capabilities?group="+encodeURIComponent(data.taxon.organismGroup));
        if(profileResponse.ok) setCapability(await profileResponse.json() as CapabilityResponse);
        else setCapability({message:"Capability profile could not be loaded.",caveat:"Only verified workflow adapters should be executed."});
      }
    } catch(e) { setError(e instanceof Error?e.message:"Could not resolve organism identity."); }
    finally {setBusy(false);}
  }
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(!query.trim()) return;
    await resolveTaxon({query:query.trim()});
  }

  return (
    <WorkspaceShell active="Overview" dataMode="supabase">
      <div className="mx-auto max-w-7xl space-y-7">
        <header className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-[#0b1720] via-[#10232b] to-[#12353a] p-6 sm:p-9">
          <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full border border-cyan-800/30" />
          <div className="pointer-events-none absolute -right-7 -top-10 h-52 w-52 rounded-full border border-cyan-700/30" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold tracking-[.24em] text-cyan-300"><Sparkles size={14}/> MARKOS BIO <span className="text-slate-500">/</span> RESEARCH OPERATING SYSTEM</div>
            <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_260px] lg:items-end">
              <div>
                <h1 className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-white sm:text-5xl">From pathogen intelligence to evidence-backed countermeasures.</h1>
                <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">A unified research environment for viruses, bacteria, protozoa, fungi and helminths. Define the scientific question once. Markos Bio builds the applicable workflow around the organism, target, evidence and countermeasure strategy.</p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Link href="/programmes" className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 text-sm font-semibold text-white hover:bg-cyan-500"><BookOpen size={16}/> Create research programme <ArrowRight size={15}/></Link>
                  <Link href="/organism-intelligence" className="inline-flex items-center gap-2 rounded-lg border border-slate-600 bg-slate-950/30 px-4 py-3 text-sm font-medium text-slate-200 hover:border-cyan-600"><Microscope size={16}/> Organism workspace</Link>
                </div>
              </div>
              <div className="hidden rounded-xl border border-cyan-900/70 bg-slate-950/35 p-4 lg:block">
                <div className="flex items-center gap-2 text-xs font-semibold text-cyan-200"><Workflow size={15}/> AUTOMATION PRINCIPLE</div>
                <p className="mt-3 text-sm leading-6 text-slate-300">Automate retrieval, preparation, analysis, linking and reporting wherever validated workflows exist.</p>
                <p className="mt-2 text-xs leading-5 text-slate-500">Keep scientific judgement, exceptions and ratification explicit.</p>
              </div>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-slate-700/80 pt-4 text-xs">
              <span className="text-slate-400">Active programme</span>
              {activeProgrammeId ? <span className="inline-flex items-center gap-2 rounded-full border border-emerald-700/70 bg-emerald-950/40 px-3 py-1.5 text-emerald-200"><CheckCircle2 size={13}/> Programme selected</span> : <span className="rounded-full border border-amber-700/70 bg-amber-950/30 px-3 py-1.5 text-amber-200">No active programme selected</span>}
              <span className="text-slate-600">·</span><span className="text-slate-400">Universal organism model</span><span className="text-slate-600">·</span><span className="text-slate-400">Evidence-first automation</span>
            </div>
          </div>
        </header>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,.85fr)]">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-900 bg-cyan-950/50 text-cyan-300"><Search size={18}/></div>
              <div><p className="text-[10px] font-semibold tracking-[.2em] text-cyan-300">START A RESEARCH INVESTIGATION</p><h2 className="mt-1 text-xl font-semibold text-white">Resolve the organism</h2><p className="mt-1 text-xs leading-5 text-slate-400">Start with a scientific name, synonym or NCBI Taxonomy ID. Exact taxonomic identity is checked before the research workflow is configured.</p></div>
            </div>
            <form onSubmit={submit} className="mt-5 space-y-4">
              <label className="block text-xs font-medium text-slate-300">Organism name or taxonomy ID
                <input required value={query} onChange={e=>setQuery(e.target.value)} placeholder="e.g. Bundibugyo virus, Plasmodium falciparum, Mycobacterium tuberculosis" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-3 text-sm text-white placeholder:text-slate-600"/>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-slate-300">Strain / lineage <span className="font-normal text-slate-500">Optional</span><input value={strain} onChange={e=>setStrain(e.target.value)} placeholder="e.g. H37Rv, 3D7, lineage" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white placeholder:text-slate-600"/></label>
                <label className="block text-xs font-medium text-slate-300">Isolate ID <span className="font-normal text-slate-500">Optional</span><input value={isolate} onChange={e=>setIsolate(e.target.value)} placeholder="If known" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white placeholder:text-slate-600"/></label>
              </div>
              <label className="block text-xs font-medium text-slate-300">Primary research objective
                <select value={objective} onChange={e=>setObjective(e.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-3 text-sm text-white">
                  {objectives.map(([value,label])=><option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <button type="submit" disabled={busy||!query.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-50">
                {busy?<><LoaderCircle size={16} className="animate-spin"/> Resolving and configuring workflow…</>:<><Search size={16}/> Resolve organism and build workflow <ArrowRight size={15}/></>}
              </button>
            </form>
            {error&&<p role="alert" className="mt-4 rounded-lg border border-rose-900 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</p>}
            {resolution?.status==="ambiguous"&&<div className="mt-5 rounded-xl border border-amber-800/70 bg-amber-950/20 p-4"><h3 className="text-sm font-semibold text-amber-200">Select the correct taxonomic identity</h3><p className="mt-1 text-xs text-slate-400">The search returned multiple candidates. Markos Bio will not silently choose between them.</p><div className="mt-3 space-y-2">{resolution.candidates?.map(t=><button type="button" key={t.taxId} onClick={()=>void resolveTaxon({taxonomyId:t.taxId})} className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3 text-left hover:border-cyan-700"><span><b className="block text-sm text-slate-100">{t.scientificName}</b><small className="text-xs text-slate-500">TaxID {t.taxId} · {t.rank} · {t.organismGroup}</small></span><ChevronRight size={16} className="shrink-0 text-slate-500"/></button>)}</div></div>}
          </div>

          <aside className="rounded-2xl border border-slate-800 bg-[#0d171e] p-5 sm:p-6">
            <p className="text-[10px] font-semibold tracking-[.2em] text-slate-500">SUPPORTED ORGANISM CLASSES</p>
            <h2 className="mt-2 text-lg font-semibold text-white">One system. Different biology.</h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {organismOptions.map(item=><div key={item.key} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3"><div className="flex items-center gap-2"><CircleDot size={13} className="text-cyan-400"/><span className="text-xs font-semibold text-slate-200">{item.label}</span></div><p className="mt-2 text-[10px] leading-4 text-slate-500">{item.examples}</p></div>)}
            </div>
            <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/50 p-3"><div className="flex items-center gap-2 text-xs font-semibold text-slate-200"><ShieldCheck size={14} className="text-emerald-400"/> Applicability before execution</div><p className="mt-2 text-xs leading-5 text-slate-400">A workflow is only recommended when its organism, target, data and scientific prerequisites are satisfied. Conditional does not mean ready to run.</p></div>
          </aside>
        </section>

        {resolution?.taxon&&<section className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-900/60 bg-emerald-950/15 p-4">
            <div><div className="flex items-center gap-2 text-[10px] font-semibold tracking-widest text-emerald-300"><CheckCircle2 size={13}/> TAXONOMY IDENTITY RESOLVED</div><h2 className="mt-1 text-xl font-semibold text-white">{resolution.taxon.scientificName}</h2><p className="mt-1 text-xs text-slate-400">NCBI Taxonomy ID {resolution.taxon.taxId} · {resolution.taxon.rank} · {resolution.taxon.organismGroup}{strain?" · "+strain:""}{isolate?" · Isolate "+isolate:""}</p><p className="mt-1 text-[11px] text-slate-500">{resolution.taxon.lineage.slice(-5).join(" › ")}</p></div>
            <div className="text-right"><span className="inline-flex rounded-full border border-emerald-800 bg-emerald-950/40 px-3 py-1.5 text-[10px] text-emerald-200">{resolution.persistence??"resolved"}</span><a href={resolution.taxon.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 block text-[10px] text-cyan-300 underline">View NCBI taxonomy record</a></div>
          </div>

          {plan&&<div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[10px] font-semibold tracking-widest text-cyan-300">GENERATED RESEARCH TEMPLATE</p><h3 className="mt-1 text-lg font-semibold text-white">Your organism-aware workflow</h3></div><span className="rounded-full border border-cyan-900 bg-cyan-950/40 px-3 py-1 text-[10px] text-cyan-200">Template v{plan.schemaVersion}</span></div>
              <div className="mt-4 space-y-2">
                {plan.analyses.map((item,index)=><div key={item.key} className="flex items-start gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-cyan-950 text-[10px] text-cyan-200">{index+1}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-xs text-slate-100">{item.title}</b><span className="rounded-full border border-amber-900/70 bg-amber-950/30 px-2 py-0.5 text-[9px] text-amber-200">Conditional</span></div><p className="mt-1 text-[11px] leading-5 text-slate-500">{item.rationale}</p></div></div>)}
              </div>
              <div className="mt-4 flex flex-wrap gap-2"><Link href="/organism-intelligence" className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-3 py-2.5 text-xs font-semibold text-white">Continue to organism evidence <ArrowRight size={14}/></Link><Link href="/targets" className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2.5 text-xs text-slate-200">Target workspace <Target size={14}/></Link></div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5">
              <p className="text-[10px] font-semibold tracking-widest text-slate-500">CAPABILITY PROFILE</p>
              {capability?.profile?<><h3 className="mt-2 text-base font-semibold text-white">{capability.profile.profile_key} · v{capability.profile.version}</h3><p className="mt-2 text-xs leading-5 text-slate-400">{capability.profile.limitations?.join(" · ")||capability.message}</p><div className="mt-4 flex flex-wrap gap-2">{(capability.profile.supported_domains??[]).map(domain=><span key={domain} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-300">{domain}</span>)}</div></>:<p className="mt-2 text-xs leading-5 text-slate-400">{capability?.message??"No specialist capability profile is configured for this organism class. The general evidence-first workflow remains available."}</p>}
              <div className="mt-4 rounded-lg border border-amber-900/60 bg-amber-950/20 p-3"><p className="text-[11px] font-semibold text-amber-200">Execution integrity</p><p className="mt-1 text-[11px] leading-5 text-slate-400">{capability?.caveat??"Workflow templates do not imply that every analysis adapter is implemented or validated. Only connected, tested services may execute."}</p></div>
            </div>
          </div>}
        </section>}

        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-semibold tracking-[.2em] text-cyan-300">THE UNIVERSAL RESEARCH LIFECYCLE</p><h2 className="mt-1 text-2xl font-semibold text-white">Three connected tracks</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">The overall journey remains consistent. The scientific methods inside each track adapt to the organism and research objective.</p></div><Link href="/research-activity" className="inline-flex items-center gap-2 text-xs text-cyan-300 hover:text-cyan-200">Research activity <ArrowRight size={14}/></Link></div>
          <div className="grid gap-4 lg:grid-cols-3">
            {tracks.map(track=><article key={track.key} className="rounded-2xl border border-slate-800 bg-gradient-to-b from-slate-900/80 to-slate-950/70 p-5"><div className="flex items-center justify-between"><span className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-900 bg-cyan-950/50 text-cyan-300"><track.icon size={17}/></span><span className="font-mono text-xs text-slate-500">TRACK {track.key}</span></div><h3 className="mt-4 text-base font-semibold text-white">{track.title}</h3><p className="mt-2 min-h-10 text-xs leading-5 text-slate-400">{track.description}</p><ul className="mt-4 space-y-2">{track.items.map(item=><li key={item} className="flex items-start gap-2 text-[11px] leading-5 text-slate-300"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-cyan-500"/>{item}</li>)}</ul></article>)}
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><Dna size={18} className="text-cyan-300"/><h3 className="mt-3 text-sm font-semibold text-slate-100">Organism-aware, not organism-locked</h3><p className="mt-1 text-xs leading-5 text-slate-400">The same platform supports multiple pathogen classes without assuming identical biology or analysis methods.</p></div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><FlaskConical size={18} className="text-cyan-300"/><h3 className="mt-3 text-sm font-semibold text-slate-100">Automate repeatable work</h3><p className="mt-1 text-xs leading-5 text-slate-400">Retrieve, standardise, validate, analyse and connect data automatically wherever a tested adapter exists.</p></div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><ShieldCheck size={18} className="text-cyan-300"/><h3 className="mt-3 text-sm font-semibold text-slate-100">Keep evidence defensible</h3><p className="mt-1 text-xs leading-5 text-slate-400">Preserve source provenance, analysis versions, limitations and the difference between predictions and experimental results.</p></div>
        </section>
      </div>
    </WorkspaceShell>
  );
}
