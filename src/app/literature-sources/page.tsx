"use client";
import { useEffect, useMemo, useState } from "react";
import { WorkspaceShell } from "@/components/workspace-modules";
import {
  savePhase2Target, updatePhase2Target, savePhase2Source, loadPhase2,
  linkPhase2Source, linkPhase2TargetToCompound, deletePhase2Link,
} from "@/app/actions/phase2-registry";
import { getActiveProgrammePreference } from "@/app/actions/workspace-preferences";

type Paper = { title:string; authors:string; journal:string; year:number|null; abstract:string; doi:string; pmid:string; url:string; classification:"published_literature"|"external_database"|"imported_dataset"|"demonstration_data" };
type EntityType = "gene"|"protein"|"biological_target"|"target"|"compound"|"experiment"|"candidate";
const control = "mt-1 block w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500";
const primary = "inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50";
const labelClass = "block min-w-0 text-sm font-medium text-slate-300";
const entityTypes:EntityType[] = ["gene","protein","biological_target","target","compound","experiment","candidate"];
const labelEntity = (v:string) => v.replaceAll("_"," ");
export default function LiteratureSourcesPage() {
  const [symbol,setSymbol] = useState("BCL11A"), [organism,setOrganism] = useState("Homo sapiens");
  const [resolved,setResolved] = useState<any>(null), [classification,setClassification] = useState("transcriptional regulator");
  const [rationale,setRationale] = useState(""), [genetic,setGenetic] = useState(""), [functional,setFunctional] = useState("");
  const [pharm,setPharm] = useState(""), [limits,setLimits] = useState(""), [editingTargetId,setEditingTargetId] = useState("");
  const [identifier,setIdentifier] = useState(""), [paper,setPaper] = useState<Paper|null>(null);
  const [registry,setRegistry] = useState<any>(null), [activeProgrammeId,setActiveProgrammeId] = useState("");
  const [linkSelections,setLinkSelections] = useState<Record<string,string>>({}), [linkNotes,setLinkNotes] = useState<Record<string,string>>({});
  const [compoundId,setCompoundId] = useState(""), [targetId,setTargetId] = useState("");
  const [relationshipNote,setRelationshipNote] = useState(""), [relationshipEdits,setRelationshipEdits] = useState<Record<string,string>>({});
  const [busy,setBusy] = useState(false), [message,setMessage] = useState("");

  const refresh = async (programmeId=activeProgrammeId) => {
    const result = await loadPhase2(programmeId || undefined);
    if (!result.ok) { setMessage(result.message ?? "Could not load Phase 2 records."); return; }
    setRegistry(result);
  };
  useEffect(() => {
    let live = true;
    const sync = async (id?:string) => {
      let selected = id;
      if (selected === undefined) {
        const preference = await getActiveProgrammePreference();
        if (!preference.ok) { if (live) setMessage(preference.message ?? "Could not load active programme."); return; }
        selected = preference.programmeId;
      }
      if (!live) return;
      setActiveProgrammeId(selected || "");
      setTargetId("");setCompoundId("");
      const result = await loadPhase2(selected || undefined);
      if (live && result.ok) setRegistry(result);
      else if (live) setMessage(result.message ?? "Could not load saved research records.");
    };
    void sync();
    const handler = (event:Event) => void sync((event as CustomEvent<string>).detail ?? "");
    window.addEventListener("markos-active-programme-change",handler);
    return () => { live=false; window.removeEventListener("markos-active-programme-change",handler); };
  }, []);

  const targets = registry?.targets ?? [];
  const sources = registry?.sources ?? [];
  const projects = registry?.projects ?? [];
  const projectLiteratureLinks = registry?.projectLiteratureLinks ?? [];
  const visibleProjectIds = new Set(projects.map((p:any)=>p.id));
  const compounds = registry?.compounds ?? [];
  const programmes = registry?.programmes ?? [];
  const programmeName = programmes.find((p:any)=>p.id===activeProgrammeId)?.name ?? "No programme selected";
  const allEntities = useMemo(() => {
    if (!registry) return [] as {key:string;label:string;type:EntityType}[];
    const groups:[EntityType,any[]][] = [
      ["biological_target",registry.targets ?? []],["target",registry.legacyTargets ?? []],
      ["gene",registry.genes ?? []],["protein",registry.proteins ?? []],
      ["compound",registry.compounds ?? []],["experiment",registry.experiments ?? []],["candidate",registry.candidates ?? []],
    ];
    return groups.flatMap(([type,rows])=>rows.map((x:any)=>({key:type+":"+x.id,type,label:x.gene_symbol||x.protein_name||x.target_classification||x.preferred_name||x.name||x.label||x.candidate_key||x.id})));
  },[registry]);

  async function resolveGene() {
    setBusy(true); setMessage("");
    try {
      const response=await fetch("/api/biology/gene/resolve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({symbol,organism})});
      const data=await response.json(); if(!response.ok) throw new Error(data.error);
      setResolved(data); setMessage("Gene and protein identifiers retrieved. Review the match before saving your hypothesis.");
    } catch(e) { setMessage(e instanceof Error?e.message:"Gene resolver failed."); }
    finally { setBusy(false); }
  }
  async function saveTarget() {
    if(!resolved||!activeProgrammeId) return;
    setBusy(true);
    const payload={gene:resolved.gene,protein:resolved.protein,classification,rationale,genetic,functional,pharmacological:pharm,limitations:limits,programmeId:activeProgrammeId};
    const result=editingTargetId?await updatePhase2Target({id:editingTargetId,...payload}):await savePhase2Target(payload);
    setMessage(result.ok?(editingTargetId?"Target hypothesis updated.":"Target hypothesis saved to the active programme."):(result.message??"Target could not be saved."));
    if(result.ok){if("target" in result && result.target?.id)setTargetId(result.target.id);setEditingTargetId("");await refresh();}
    setBusy(false);
  }
  function editTarget(target:any) {
    const gene=(registry?.genes??[]).find((g:any)=>g.id===target.gene_id);
    const protein=(registry?.proteins??[]).find((p:any)=>p.id===target.protein_id);
    if(!gene){setMessage("The linked gene record is missing. This target cannot be edited until its gene identity is restored.");return;}
    setResolved({gene:{symbol:gene.gene_symbol,name:gene.gene_name||"",ncbiGeneId:gene.ncbi_gene_id||"",ensemblId:gene.ensembl_id||"",organism:gene.organism,associatedDisease:gene.associated_disease||"",functionalAnnotation:gene.functional_annotation||"",sourceUrl:gene.source_url||""},protein:protein?{name:protein.protein_name,uniprotId:protein.uniprot_id||"",sequence:protein.amino_acid_sequence||"",organism:protein.organism,sourceUrl:protein.source_url||""}:null});
    setSymbol(gene.gene_symbol);setOrganism(gene.organism);setClassification(target.target_classification||"other");setRationale(target.therapeutic_rationale||"");
    setGenetic(target.genetic_evidence||"");setFunctional(target.functional_evidence||"");setPharm(target.pharmacological_evidence||"");setLimits(target.known_limitations||"");
    setEditingTargetId(target.id);setTargetId(target.id);setMessage("Target loaded into the hypothesis form and compound-link selector.");window.scrollTo({top:0,behavior:"smooth"});
  }
  async function lookupPaper() {
    setBusy(true);setMessage("");
    try {const response=await fetch("/api/literature/lookup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({identifier})});const data=await response.json();if(!response.ok)throw new Error(data.error);setPaper(data);setMessage("Paper metadata retrieved. Review it, then add it to the registry.");}
    catch(e){setMessage(e instanceof Error?e.message:"Literature lookup failed.");}finally{setBusy(false);}
  }
  async function savePaper() {
    if(!paper)return;setBusy(true);const result=await savePhase2Source(paper);
    setMessage(result.ok?"Paper added to the literature registry.":(result.message??"Could not save paper."));
    if(result.ok){setPaper(null);setIdentifier("");await refresh();}setBusy(false);
  }
  async function linkSource(sourceId:string) {
    const selection=linkSelections[sourceId]||"";const [entityType,entityId]=selection.split(":");
    if(!entityType||!entityId)return;
    setBusy(true);const result=await linkPhase2Source({sourceId,entityType:entityType as EntityType,entityId,note:linkNotes[sourceId]||""});
    setMessage(result.ok?"Literature linked to the selected record.":(result.message??"Could not link literature."));
    if(result.ok)await refresh();setBusy(false);
  }
  async function updateLiteratureLink(link:any) {
    const note=linkNotes[link.id]??link.note??"";
    setBusy(true);const result=await linkPhase2Source({sourceId:link.literature_source_id,entityType:link.entity_type,entityId:link.entity_id,note});
    setMessage(result.ok?"Supporting note updated.":(result.message??"Could not update supporting note."));
    if(result.ok)await refresh();setBusy(false);
  }
  async function removeLink(id:string) {
    setBusy(true);const result=await deletePhase2Link({id,kind:"literature"});
    setMessage(result.ok?"Literature link removed.":(result.message??"Could not remove link."));
    if(result.ok)await refresh();setBusy(false);
  }
  async function saveCompoundLink() {
    if(!compoundId||!targetId||!relationshipNote.trim())return;
    setBusy(true);const result=await linkPhase2TargetToCompound({compoundId,targetId,rationale:relationshipNote});
    setMessage(result.ok?"Compound-to-target relationship saved.":(result.message??"Could not save relationship."));
    if(result.ok){setRelationshipNote("");await refresh();}setBusy(false);
  }
  async function updateCompoundLink(link:any) {
    const value=relationshipEdits[link.id]??link.rationale??"";
    setBusy(true);const result=await linkPhase2TargetToCompound({compoundId:link.source_id,targetId:link.target_id,rationale:value});
    setMessage(result.ok?"Relationship rationale updated.":(result.message??"Could not update relationship."));
    if(result.ok)await refresh();setBusy(false);
  }
  async function removeCompoundLink(id:string) {
    setBusy(true);const result=await deletePhase2Link({id,kind:"compound"});
    setMessage(result.ok?"Compound-to-target relationship removed.":(result.message??"Could not remove relationship."));
    if(result.ok)await refresh();setBusy(false);
  }

  const compoundLinks=(registry?.evidenceLinks??[]).filter((x:any)=>x.source_type==="compound"&&x.target_type==="biological_target");
  const roleRecordName=(type:string,id:string)=> {
    const entity=allEntities.find(x=>x.type===type&&x.key.endsWith(":"+id));
    return entity?.label??id;
  };
  const field=(label:string,value:string,onChange:(v:string)=>void,kind:"text"|"textarea"|"select"="textarea",placeholder="",rows=4)=>
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <label className="block w-full text-sm font-medium text-slate-300">{label}</label>
      {kind==="select"?
        <select aria-label={label} className={control+" mt-0 w-full"} value={value} onChange={e=>onChange(e.target.value)}><option value="">Choose classification</option>{["transcriptional regulator","enzyme","kinase","receptor","transporter","ion channel","structural protein","other"].map(v=><option key={v} value={v}>{v}</option>)}</select>:
        kind==="text"?<input aria-label={label} className={control+" mt-0 w-full"} value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/>:
        <textarea aria-label={label} rows={rows} placeholder={placeholder} className={control+" mt-0 block w-full resize-y leading-6"} style={{minHeight:label==="Therapeutic Rationale"?90:80}} value={value} onChange={e=>onChange(e.target.value)}/>}
    </div>;

  return <WorkspaceShell active="Genes, proteins & literature" dataMode="supabase">
    <main className="mx-auto max-w-7xl space-y-6 p-4 text-slate-100 md:p-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">Phase 2 · Scientific identity & provenance</p><h1 className="mt-2 text-2xl font-semibold md:text-3xl">Genes, proteins & literature</h1><p className="mt-1 text-sm text-slate-400">Define your biological target hypothesis, attach supporting literature, and link candidate compounds.</p></div>
        <div className="rounded-full border border-emerald-700/70 bg-emerald-950/50 px-3 py-2 text-xs font-semibold text-emerald-200">Active programme · {programmeName}</div>
      </header>
      {message&&<p role="status" className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-200">{message}</p>}

      <section id="gene-protein-resolver" className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Biological identity · Gene resolution</p><h2 className="mt-1 text-xl font-semibold">Gene & protein resolver</h2><p className="mt-1 text-sm text-slate-400">Resolve and review the gene identity, encoded protein, organism and authoritative database cross-references before defining a target hypothesis.</p></div>{editingTargetId&&<span className="rounded-full border border-amber-700 px-3 py-1 text-xs text-amber-200">Editing saved hypothesis</span>}</div>

        <div id="target-hypothesis" className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-emerald-400">Next stage · Target hypothesis</p><h2 className="mb-3 text-lg font-semibold text-slate-100">Formulate and assess the target hypothesis</h2><p className="mb-3 text-sm text-slate-400">After reviewing gene identity, protein evidence and the biological target, document the therapeutic rationale, supporting evidence and known limitations.</p><h3 className="mb-3 text-sm font-semibold text-slate-200">Saved target hypotheses</h3>
          {targets.length===0?<p className="text-sm text-slate-500">No target hypotheses have been saved to this programme yet.</p>:
            <div className="grid gap-2 md:grid-cols-2">{targets.map((t:any)=><button type="button" key={t.id} onClick={()=>editTarget(t)} className={"rounded-lg border p-3 text-left transition "+(editingTargetId===t.id?"border-emerald-600 bg-emerald-950/30":"border-slate-800 bg-slate-900 hover:border-slate-600")}>
              <span className="block text-sm font-semibold">{t.target_classification}</span><span className="mt-1 block line-clamp-2 text-xs text-slate-400">{t.therapeutic_rationale}</span><span className="mt-2 block text-[11px] text-slate-500">{t.validation_status} · {new Date(t.created_at).toLocaleDateString()}</span>
            </button>)}</div>}
        </div>

        <div className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className={labelClass}>Gene symbol<input className={control} value={symbol} onChange={e=>setSymbol(e.target.value)} placeholder="e.g. BCL11A"/></label>
          <label className={labelClass}>Organism<input className={control} value={organism} onChange={e=>setOrganism(e.target.value)} placeholder="e.g. Homo sapiens"/></label>
          <button type="button" disabled={busy||!symbol.trim()||!organism.trim()} onClick={resolveGene} className={primary}>Resolve Gene & Protein</button>
        </div>
        {resolved&&<div className="rounded-xl border border-emerald-800/70 bg-emerald-950/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold text-emerald-200">Gene identity resolved</span><span className="rounded-full bg-emerald-900/70 px-2.5 py-1 text-xs text-emerald-200">Review match before saving</span></div>
          <div className="mt-2 grid gap-3 text-sm sm:grid-cols-3"><div><span className="text-xs text-slate-500">Official gene</span><p className="font-medium">{resolved.gene.symbol} · {resolved.gene.name}</p><p className="text-xs text-slate-400">NCBI Gene ID: {resolved.gene.ncbiGeneId||"Not found"}</p></div><div><span className="text-xs text-slate-500">Protein</span><p className="font-medium">{resolved.protein?.name??"Protein unresolved"}</p><p className="text-xs text-slate-400">UniProt: {resolved.protein?.uniprotId??"Not found"}</p></div><div><span className="text-xs text-slate-500">Organism & cross-reference</span><p className="font-medium">{resolved.gene.organism}</p><p className="text-xs text-slate-400">Ensembl: {resolved.gene.ensemblId||"Not found"}</p></div></div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-emerald-300"><a href={resolved.gene.sourceUrl} target="_blank" rel="noreferrer" className="underline">NCBI record</a>{resolved.protein?.sourceUrl&&<a href={resolved.protein.sourceUrl} target="_blank" rel="noreferrer" className="underline">UniProt record</a>}</div>
        </div>}

        <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
          {field("Target Classification",classification,setClassification,"select")}
          {field("Therapeutic Rationale",rationale,setRationale,"textarea","Explain the biological rationale for targeting this gene/protein...",4)}
          {field("Genetic Evidence",genetic,setGenetic,"textarea","e.g., GWAS associations, knockout phenotypes, human mutations...",4)}
          {field("Functional Evidence",functional,setFunctional,"textarea","e.g., RNAi/CRISPR screen results, pathway validation...",4)}
          {field("Pharmacological Evidence",pharm,setPharm,"textarea","e.g., Tool compounds, IC50 data, animal model efficacy...",4)}
          {field("Known Limitations & Risks",limits,setLimits,"textarea","e.g., Toxicity concerns, off-target effects, resistance mechanisms...",4)}
        </div>
        <div className="mt-3 flex w-full flex-col items-start gap-2 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy||!resolved||!activeProgrammeId} onClick={saveTarget} className={primary}>{busy?"Saving…":"Save Target Hypothesis"}</button>{editingTargetId&&<button type="button" className={secondary} onClick={()=>{setEditingTargetId("");setResolved(null);setMessage("Editing cancelled.");}}>Cancel edit</button>}</div>
          <p className="text-xs text-slate-500">Hypotheses are saved to the active programme as unassessed until separately validated.</p>
        </div>
      </section>

      <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 md:p-6">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Step 2</p><h2 className="mt-1 text-xl font-semibold">Literature & citations</h2><p className="mt-1 text-sm text-slate-400">Add papers once, then connect each citation to the target or research record it supports.</p></div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"><label className={labelClass}>DOI or PubMed PMID<input className={control} value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder="10.xxxx/... or PMID"/></label><button type="button" disabled={busy||!identifier.trim()} onClick={lookupPaper} className={primary+" self-end"}>Look Up & Add</button></div>
        {paper&&<div className="rounded-xl border border-slate-700 bg-slate-950/70 p-4"><h3 className="mb-3 text-sm font-semibold">Review paper metadata before saving</h3><div className="grid gap-3 md:grid-cols-2">
          <label className={labelClass+" md:col-span-2"}>Title<input className={control} value={paper.title} onChange={e=>setPaper({...paper,title:e.target.value})}/></label>
          <label className={labelClass}>Authors<input className={control} value={paper.authors} onChange={e=>setPaper({...paper,authors:e.target.value})}/></label>
          <label className={labelClass}>Journal<input className={control} value={paper.journal} onChange={e=>setPaper({...paper,journal:e.target.value})}/></label>
          <label className={labelClass}>Publication year<input type="number" className={control} value={paper.year??""} onChange={e=>setPaper({...paper,year:e.target.value?Number(e.target.value):null})}/></label>
          <label className={labelClass}>Source type<select className={control} value={paper.classification} onChange={e=>setPaper({...paper,classification:e.target.value as Paper["classification"]})}><option value="published_literature">Published literature</option><option value="external_database">External database</option><option value="imported_dataset">Imported dataset</option><option value="demonstration_data">Demonstration data</option></select></label>
          <label className={labelClass+" md:col-span-2"}>Abstract<textarea rows={3} className={control} value={paper.abstract} onChange={e=>setPaper({...paper,abstract:e.target.value})}/></label>
        </div><div className="mt-3 flex gap-2"><button type="button" className={primary} disabled={busy} onClick={savePaper}>Add to literature registry</button><button type="button" className={secondary} onClick={()=>setPaper(null)}>Cancel</button></div></div>}
        {sources.length===0?<p className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-sm text-slate-500">No literature sources saved yet.</p>:
          <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-800"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-950 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Paper</th><th className="p-3">Retrieved for project</th><th className="p-3">Link to target / record</th><th className="p-3">Supporting note</th><th className="p-3">Action</th></tr></thead><tbody>{sources.map((s:any)=><tr key={s.id} className="border-t border-slate-800 align-top"><td className="max-w-sm p-3"><p className="font-medium text-slate-100">{s.title}</p><p className="mt-1 text-xs text-slate-400">{s.authors||"Authors unavailable"} · {s.publication_year||"Year n/a"}{s.doi?" · DOI "+s.doi:s.pmid?" · PMID "+s.pmid:""}</p></td><td className="min-w-52 p-3">{projectLiteratureLinks.filter((l:any)=>l.literature_source_id===s.id&&visibleProjectIds.has(l.project_id)).map((l:any)=><div key={l.id} className="mb-2 rounded-lg border border-cyan-900/60 bg-cyan-950/20 p-2 text-xs"><b className="text-cyan-200">{projects.find((p:any)=>p.id===l.project_id)?.title??"Linked research project"}</b><p className="mt-1 text-slate-300">Relevance: {l.relevance} · {l.relevance_method}</p>{l.relevance_reasons?.length>0&&<p className="mt-1 text-slate-400">{l.relevance_reasons.join("; ")}</p>}</div>)}{!projectLiteratureLinks.some((l:any)=>l.literature_source_id===s.id&&visibleProjectIds.has(l.project_id))&&<span className="text-xs text-slate-500">No project link</span>}</td><td className="min-w-64 p-3"><select className={control+" mt-0"} value={linkSelections[s.id]??""} onChange={e=>setLinkSelections(old=>({...old,[s.id]:e.target.value}))}><option value="">Choose target / record</option>{allEntities.map(x=><option key={x.key} value={x.key}>{labelEntity(x.type)} · {x.label}</option>)}</select><div className="mt-2 flex flex-wrap gap-1">{(registry?.sourceLinks??[]).filter((l:any)=>l.literature_source_id===s.id).map((l:any)=><div key={l.id} className="mt-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2"><div className="flex items-center justify-between gap-2 text-xs text-emerald-200"><span>{labelEntity(l.entity_type)} · {roleRecordName(l.entity_type,l.entity_id)}</span><button type="button" onClick={()=>removeLink(l.id)} className="text-rose-300 hover:text-rose-200" aria-label="Remove literature link">Remove</button></div><input className={control+" mt-2"} value={linkNotes[l.id]??l.note??""} onChange={e=>setLinkNotes(old=>({...old,[l.id]:e.target.value}))} placeholder="Supporting note"/><button type="button" className={secondary+" mt-2"} disabled={busy} onClick={()=>updateLiteratureLink(l)}>Save note</button></div>)}</div></td><td className="min-w-52 p-3"><input className={control+" mt-0"} value={linkNotes[s.id]??""} onChange={e=>setLinkNotes(old=>({...old,[s.id]:e.target.value}))} placeholder="What does this paper support?"/></td><td className="p-3"><button type="button" className={secondary} disabled={busy||!linkSelections[s.id]} onClick={()=>linkSource(s.id)}>Link</button></td></tr>)}</tbody></table></div>}
      </section>

      <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 md:p-6">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Step 3</p><h2 className="mt-1 text-xl font-semibold">Connect compounds to target</h2><p className="mt-1 text-sm text-slate-400">Record an explicit investigated-against relationship. This does not itself validate the target or prove binding.</p></div>
        <div className="grid min-w-0 grid-cols-1 items-end gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
          <label className={labelClass}>Select compound<select aria-label="Select compound" disabled={!activeProgrammeId||compounds.length===0} className={control+" w-full disabled:cursor-not-allowed disabled:opacity-60"} value={compoundId} onChange={e=>setCompoundId(e.target.value)}><option value="">{compounds.length?"Choose compound":"No compounds available in this programme"}</option>{compounds.map((x:any)=><option key={x.id} value={x.id}>{x.preferred_name||x.name||x.canonical_smiles||("Compound "+String(x.id).slice(0,8))}</option>)}</select>{compounds.length===0&&<span className="mt-1 block text-xs text-amber-300">Add or import a compound in the active programme before linking it.</span>}</label>
          <label className={labelClass}>Select target hypothesis<select aria-label="Select target hypothesis" disabled={!activeProgrammeId||targets.length===0} className={control+" w-full disabled:cursor-not-allowed disabled:opacity-60"} value={targetId} onChange={e=>setTargetId(e.target.value)}><option value="">{targets.length?"Choose target hypothesis":"No saved target hypotheses in this programme"}</option>{targets.map((x:any)=>{const gene=(registry?.genes??[]).find((g:any)=>g.id===x.gene_id);const protein=(registry?.proteins??[]).find((p:any)=>p.id===x.protein_id);return <option key={x.id} value={x.id}>{[gene?.gene_symbol||protein?.protein_name||"Biological target",x.target_classification].filter(Boolean).join(" · ")}</option>;})}</select>{targets.length===0&&<span className="mt-1 block text-xs text-amber-300">Resolve and save a target hypothesis in Step 1. It will appear here automatically.</span>}</label>
          <label className={labelClass}>Relationship rationale<input className={control} value={relationshipNote} onChange={e=>setRelationshipNote(e.target.value)} placeholder="Why investigate this compound against this target?"/></label>
          <button type="button" className={primary} disabled={busy||!compounds.some((x:any)=>x.id===compoundId)||!targets.some((x:any)=>x.id===targetId)||!relationshipNote.trim()} onClick={saveCompoundLink}>Link Compound</button>
        </div>
        {compoundLinks.length===0?<p className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-sm text-slate-500">No compound-to-target relationships have been recorded yet.</p>:
          <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-950 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Compound</th><th className="p-3">Target hypothesis</th><th className="p-3">Relationship rationale</th><th className="p-3">Actions</th></tr></thead><tbody>{compoundLinks.map((link:any)=><tr key={link.id} className="border-t border-slate-800"><td className="p-3">{roleRecordName("compound",link.source_id)}</td><td className="p-3">{roleRecordName("biological_target",link.target_id)}</td><td className="min-w-64 p-3"><input className={control+" mt-0"} value={relationshipEdits[link.id]??link.rationale??""} onChange={e=>setRelationshipEdits(old=>({...old,[link.id]:e.target.value}))}/></td><td className="whitespace-nowrap p-3"><button type="button" className={secondary} disabled={busy||!(relationshipEdits[link.id]??link.rationale??"").trim()} onClick={()=>updateCompoundLink(link)}>Save edit</button><button type="button" className="ml-2 rounded-lg border border-rose-900 px-3 py-2 text-sm text-rose-300 hover:bg-rose-950/40" disabled={busy} onClick={()=>removeCompoundLink(link.id)}>Delete</button></td></tr>)}</tbody></table></div>}
      </section>
    </main>
  </WorkspaceShell>;
}
