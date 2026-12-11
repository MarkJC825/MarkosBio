"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Database, Dna, FileCheck2, FlaskConical, FolderOpen, LoaderCircle, Search, ShieldAlert, UploadCloud } from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-modules";
import "./target-workspace.css";
import { createResearchRecord, listResearchRecords, updateResearchRecord, deleteResearchRecord, attachTargetPrimaryCitation } from "@/app/actions/research-records";
import { listDiseaseInvestigations } from "@/app/actions/disease-investigations";
import { getActiveProgrammePreference } from "@/app/actions/workspace-preferences";
import { createBiologicalRecord, updateBiologicalRecord, listBiologicalRecords, deleteBiologicalRecord } from "@/app/actions/biological-records";
import { RecordDeleteButton } from "@/components/record-delete-button";
import { useActiveWorkspace } from "@/components/active-workspace-context";
import { assessTargetStructureCompatibility, extractPdbSeqres } from "@/lib/biology/target-structure-compatibility";
import { OutbreakDiscoveryPanel } from "@/components/outbreak-discovery-panel";
import { OutbreakBatchScreening } from "@/components/outbreak-batch-screening";
const Molecule3DViewer = dynamic(() => import("@/components/visualizers/Molecule3DViewer"), { ssr: false, loading: () => <div className="molecule-viewer-loading">Loading 3D protein structure…</div> });

type Investigation = { id:string; name:string; disease:string; pathogen:string|null; pathogen_type:string; };
type TargetRow = { id:string; preferred_name:string; variant_construct?:string|null; gene_symbol:string|null; organism:string; taxon_id:string|null; uniprot_accession:string|null; target_class:string|null; protein_sequence:string|null; sequence_checksum:string|null; structure_accession:string|null; structure_source:string|null; structure_version:string|null; biological_rationale:string|null; validation_status:string; disease_investigation_id:string|null; };
type BioRecord = { id:string; target_id:string|null; disease_investigation_id:string|null; record_type:string; label:string; accession:string|null; sha256:string; validation_method:string; validation_summary:Record<string,unknown>; content_text?:string; created_at:string; };
type SequenceResult = { valid:boolean; header:string|null; sequence:string; length:number; ambiguousResidues:number; composition:Record<string,number>; sha256:string; validation:string; method:string; };
type StructureResult = { valid:boolean; format:string; sha256:string; lineCount:number; atomRecords:number; hetatmRecords:number; chainCount:number; modelRecords:number; chains:{chain:string;residueCount:number;atomRecords:number;meanBFactor:number|null}[]; structure_suitability?:{header:string|null;experimental_method:string|null;resolution_angstrom:number|null;missing_residues:string[];hetero_residues:{residue_name:string;atom_count:number}[];co_crystallized_ligands:{residue_name:string;atom_count:number;common_name:string|null}[];cofactors:{residue_name:string;atom_count:number;common_name:string|null}[]}; warnings:string[]; limitations:string[]; method:string; };
type TargetForm = { name:string; variant:string; gene:string; organism:string; targetClass:string; rationale:string; uniprot:string; taxonId:string; };
const emptyForm:TargetForm={name:"",variant:"",gene:"",organism:"",targetClass:"protein",rationale:"",uniprot:"",taxonId:""};

export function TargetWorkspace({initialInvestigationId=""}:{initialInvestigationId?:string}) {
  const [investigations,setInvestigations]=useState<Investigation[]>([]);
  const [investigationId,setInvestigationId]=useState(initialInvestigationId);
  const { activeProgrammeId, activeInvestigationId, activeTargetId, hydrated: workspaceHydrated, setSelection, setWorkspaceContext } = useActiveWorkspace();
  const [targets,setTargets]=useState<TargetRow[]>([]);
  const [records,setRecords]=useState<BioRecord[]>([]);
  const [form,setForm]=useState<TargetForm>(emptyForm);
  const [identifier,setIdentifier]=useState("");
  const [primaryCitation,setPrimaryCitation]=useState<{title:string|null;authors:string|null;journal:string|null;publicationYear:number|null;doi:string|null;pmid:string|null;sourceUrl:string|null}|null>(null);
  const [sequence,setSequence]=useState("");
  const [sequenceResult,setSequenceResult]=useState<SequenceResult|null>(null);
  const [structureText,setStructureText]=useState("");
  const [structureId,setStructureId]=useState("");
  const [structureResult,setStructureResult]=useState<StructureResult|null>(null);
  const [fileName,setFileName]=useState("");
  const [advanced,setAdvanced]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [targetId,setTargetId]=useState("");
  const [savedTarget,setSavedTarget]=useState<TargetRow|null>(null);
  const [editingTargetId,setEditingTargetId]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [activeTab,setActiveTab]=useState<"copilot"|"manual"|"readiness">("copilot");

  const refreshSequence = useRef(0);
  const hasExplicitInvestigation = useRef(Boolean(initialInvestigationId));

  async function refresh(programmeId?: string, selectDefault = false) {
    const sequence = ++refreshSequence.current;
    const [d,t,b] = await Promise.all([listDiseaseInvestigations(programmeId),listResearchRecords("targets"),listBiologicalRecords()]);
    if (sequence !== refreshSequence.current) return;
    if (d.ok) {
      const nextInvestigations = d.records as Investigation[];
      setInvestigations(nextInvestigations);
      if (selectDefault) {
        const requested = hasExplicitInvestigation.current ? initialInvestigationId : activeInvestigationId;
        const selected = requested && nextInvestigations.some(item => item.id === requested) ? requested : nextInvestigations[0]?.id ?? "";
        setInvestigationId(selected);
        setWorkspaceContext({ activeInvestigationId: selected, activeTargetId: "" });
        hasExplicitInvestigation.current = false;
      }
    } else {
      setInvestigations([]);
      setInvestigationId("");
      setNotice(d.message ?? "Could not load investigations.");
    }
    if (t.ok) setTargets(t.records as TargetRow[]); else setNotice(t.message ?? "Could not load targets.");
    if (b.ok) setRecords(b.records as BioRecord[]); else setNotice(b.message ?? "Could not load biological records.");
    setLoading(false);
  }

  useEffect(() => {
    let live = true;
    const onProgrammeChange = (event: Event) => {
      const selected = (event as CustomEvent<string>).detail;
      const programmeId = typeof selected === "string" ? selected : "";
      setInvestigationId("");
      setSelection("activeInvestigationId", "");
      setSelection("activeTargetId", "");
      hasExplicitInvestigation.current = false;
      setLoading(true);
      void refresh(programmeId || "all", true);
    };
    window.addEventListener("markos-active-programme-change", onProgrammeChange);
    if (workspaceHydrated) {
      void refresh(activeProgrammeId || "all", true);
    } else void getActiveProgrammePreference().then(result => {
      if (!live) return;
      if (result.ok) void refresh(result.programmeId || "all", true);
      else { setNotice(result.message ?? "Could not resolve the active programme."); setLoading(false); }
    }).catch(() => { if (live) { setNotice("Could not resolve the active programme."); setLoading(false); } });
    return () => { live = false; refreshSequence.current += 1; window.removeEventListener("markos-active-programme-change", onProgrammeChange); };
  }, [initialInvestigationId, workspaceHydrated, activeProgrammeId]);

  const selectedInvestigation=investigations.find(x=>x.id===investigationId);
  useEffect(() => { if (investigationId !== activeInvestigationId) setSelection("activeInvestigationId", investigationId); }, [investigationId, activeInvestigationId, setSelection]);
  useEffect(() => { if (activeTargetId) { const selected = targets.find(target => target.id === activeTargetId && target.disease_investigation_id === investigationId); if (selected) openTargetForEditing(selected); else if (targets.length) setSelection("activeTargetId", ""); } }, [activeTargetId, targets, investigationId, setSelection]);
  const linkedTargets=targets.filter(x=>x.disease_investigation_id===investigationId);
  const sequenceSummary=sequenceResult;
  const activeTarget=savedTarget??targets.find(x=>x.id===targetId)??null;

  async function autoFetch() {
    if(!identifier.trim())return;
    setBusy(true);setNotice("");
    try {
      const response=await fetch("/api/biology/target/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({identifier:identifier.trim()})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error??"Public database lookup failed.");
      setForm(p=>({...p,name:data.name??p.name,gene:data.gene??p.gene,organism:data.organism??p.organism,targetClass:data.targetClass??p.targetClass,uniprot:data.uniprot??p.uniprot,taxonId:data.taxonId??p.taxonId}));
      setPrimaryCitation(data.citation??null);
      if(data.structureId){setStructureId(data.structureId);}
      if(data.sequence){
        setSequence(data.sequence);
        setSequenceResult(null);
        const validationResponse=await fetch("/api/biology/sequence/validate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sequence:data.sequence})});
        const validationData=await validationResponse.json();
        if(validationResponse.ok){setSequenceResult(validationData as SequenceResult);setNotice("Imported sequence passed format and alphabet checks. Confirm organism and target identity before saving.");}
        else setNotice("Metadata imported, but sequence validation needs manual review: "+(validationData.error??"validation failed."));
      }
      if(data.structureText){setStructureText(data.structureText);setStructureId(data.structureId??identifier.toUpperCase());setStructureResult(null);}
      setNotice(data.message??"Public database metadata imported. Review the source and editable fields before saving.");
    } catch(e) {setNotice(e instanceof Error?e.message:"Could not fetch target metadata.");}
    finally {setBusy(false);}
  }

  async function validateSequence() {
    if(!sequence.trim())return;
    setBusy(true);setNotice("");setSequenceResult(null);
    try {
      const response=await fetch("/api/biology/sequence/validate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sequence})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error??"Sequence validation failed.");
      setSequenceResult(data as SequenceResult);
      setNotice("Sequence checks passed. This confirms format and alphabet only, not biological identity or function.");
    } catch(e) {setNotice(e instanceof Error?e.message:"Sequence validation failed.");}
    finally {setBusy(false);}
  }

  async function saveTarget(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy)return;
    if(!selectedInvestigation){setNotice("Select a saved disease investigation before creating a target.");return;}
    if(!sequenceResult){setNotice("Validate the protein sequence before saving this target.");return;}
    setBusy(true);setNotice("");
    const targetPayload={
      name:form.name,variant:form.variant,gene:form.gene,organism:form.organism,targetClass:form.targetClass,
      rationale:form.rationale,uniprot:form.uniprot,taxonId:form.taxonId,
      diseaseInvestigationId:investigationId,proteinSequence:sequenceResult.sequence,sequenceChecksum:sequenceResult.sha256
    };
    const created=editingTargetId ? await updateResearchRecord("targets",editingTargetId,targetPayload) : await createResearchRecord("targets",targetPayload);
    if(!created.ok){setBusy(false);setNotice(created.message??"Could not save target.");return;}
    const target=created.record as TargetRow;
    setTargetId(target.id);setSavedTarget(target);
    const sequenceRecord = records.find(record => record.target_id === target.id && record.record_type === "protein_sequence");
    const sequenceInput = {
      recordType:"protein_sequence" as const,label:form.name,organism:form.organism,geneSymbol:form.gene,
      accession:form.uniprot,sourceName:form.uniprot?"UniProtKB":"Manual input",sourceVersion:"",
      sourceUrl:form.uniprot?"https://www.uniprot.org/uniprotkb/"+encodeURIComponent(form.uniprot)+"/entry":"",
      diseaseInvestigationId:investigationId,targetId:target.id,contentText:sequenceResult.sequence,
      sha256:sequenceResult.sha256,validationMethod:sequenceResult.method,
      validationSummary:sequenceResult as unknown as Record<string,unknown>
    };
    const saved = sequenceRecord
      ? await updateBiologicalRecord(sequenceRecord.id, sequenceInput)
      : await createBiologicalRecord(sequenceInput);
    if(!saved.ok){setNotice("Target saved, but the sequence evidence record could not be attached: "+(saved.message??"retry from the record"));await refresh();setBusy(false);return;}
    if(primaryCitation?.title&&(primaryCitation.doi||primaryCitation.pmid)){
      const citationSaved=await attachTargetPrimaryCitation({
        targetId:target.id,title:primaryCitation.title,authors:primaryCitation.authors,
        journal:primaryCitation.journal,publicationYear:primaryCitation.publicationYear,
        doi:primaryCitation.doi,pmid:primaryCitation.pmid,sourceUrl:primaryCitation.sourceUrl??undefined,
        metadata:{source:form.uniprot?"UniProtKB":"RCSB PDB",accession:form.uniprot||structureId||identifier}
      });
      if(!citationSaved.ok){setNotice("Target and sequence saved. Primary citation linking needs retry: "+citationSaved.message);await refresh();setBusy(false);return;}
    }
    const wasEditing = Boolean(editingTargetId);
    const citationLinked=Boolean(primaryCitation?.title&&(primaryCitation.doi||primaryCitation.pmid));
    setNotice((wasEditing ? "Target metadata and sequence updated." : "New target saved separately and linked to the disease investigation.")+(citationLinked?" Primary database citation was linked to the target.":""));
    setEditingTargetId(null);
    setForm(emptyForm);setSequence("");setSequenceResult(null);setPrimaryCitation(null);
    await refresh();setBusy(false);
  }

  function openTargetForEditing(target:TargetRow) {
    setTargetId(target.id); setSavedTarget(target); setEditingTargetId(target.id);
    setSelection("activeTargetId",target.id);
    setForm({name:target.preferred_name||"",variant:target.variant_construct||"",gene:target.gene_symbol||"",organism:target.organism||"",targetClass:target.target_class||"protein",rationale:target.biological_rationale||"",uniprot:target.uniprot_accession||"",taxonId:target.taxon_id||""});
    if(target.protein_sequence){setSequence(target.protein_sequence);setSequenceResult({valid:true,header:null,sequence:target.protein_sequence,length:target.protein_sequence.length,ambiguousResidues:0,composition:{},sha256:target.sequence_checksum||"",validation:"Previously validated sequence; review before updating.",method:"Existing stored sequence"});}
    setNotice("Target opened. Review its saved metadata and sequence, then save changes.");
    window.scrollTo({top:0,behavior:"smooth"});
  }

  async function retrievePdb() {
    if(!structureId.trim())return;
    setBusy(true);setNotice("");setStructureResult(null);
    try {
      const response=await fetch("/api/biology/structure/pdb",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pdbId:structureId.trim()})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error??"PDB retrieval failed.");
      setStructureText(data.pdb);setStructureId(data.pdbId);setNotice("PDB coordinates retrieved from RCSB PDB. Inspect before attaching.");
    } catch(e){setNotice(e instanceof Error?e.message:"Could not retrieve PDB coordinates.");}
    finally{setBusy(false);}
  }

  async function inspectStructure() {
    if(!structureText.trim())return;
    setBusy(true);setNotice("");setStructureResult(null);
    try{
      const response=await fetch("/api/biology/structure/validate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pdb:structureText})});
      const data=await response.json();if(!response.ok)throw new Error(data.error??"Structure inspection failed.");
      setStructureResult(data as StructureResult);
      setNotice("PDB coordinate parsing completed. This is not an experimental structure-quality assessment.");
    }catch(e){setNotice(e instanceof Error?e.message:"Structure inspection failed.");}
    finally{setBusy(false);}
  }

  async function attachStructure() {
    if(!activeTarget||!structureResult||!structureResult.valid){setNotice("Save a target and inspect a parseable PDB structure before attaching it.");return;}
    setBusy(true);setNotice("");
    const accession=structureId.trim().toUpperCase()||"CUSTOM-PDB";
    const chainChecks = structureResult.chains.map(chain => {
      const chainId = chain.chain === "(blank)" ? " " : chain.chain;
      const sequence = extractPdbSeqres(structureText, chainId);
      return { chain: chain.chain, assessment: assessTargetStructureCompatibility(activeTarget.protein_sequence ?? "", sequence) };
    });
    const compatibleChain = chainChecks.find(item => item.assessment.compatible);
    if (!compatibleChain) {
      const details = chainChecks.map(item => "Chain " + item.chain + ": " + item.assessment.message).join(" | ");
      setNotice("Structure not attached: no polymer chain is an exact sequence-compatible construct of this target. Register the correct variant/construct separately. " + (details || "PDB SEQRES records are missing; identity remains unverified."));
      setBusy(false);return;
    }
    const identitySummary = { status:"compatible", method:"pdb-seqres-local-alignment-v1", selected_chain:compatibleChain.chain, assessment:compatibleChain.assessment, other_chain_assessments:chainChecks.filter(item => item.chain !== compatibleChain.chain).map(item => ({chain:item.chain,...item.assessment})) };
    const saved=await createBiologicalRecord({
      recordType:"protein_structure",label:activeTarget.preferred_name+" structure",organism:activeTarget.organism,
      geneSymbol:activeTarget.gene_symbol??"",accession,sourceName:structureId?"RCSB PDB":"User supplied PDB",
      sourceVersion:"retrieved/uploaded "+new Date().toISOString(),sourceUrl:structureId?"https://www.rcsb.org/structure/"+encodeURIComponent(accession):"",
      diseaseInvestigationId:activeTarget.disease_investigation_id??undefined,targetId:activeTarget.id,
      contentText:structureText,sha256:structureResult.sha256,validationMethod:structureResult.method,
      validationSummary:{...(structureResult as unknown as Record<string,unknown>),target_structure_compatibility:identitySummary} as Record<string,unknown>
    });
    if(!saved.ok){setNotice(saved.message??"Could not attach structure.");setBusy(false);return;}
    const updated=await updateResearchRecord("targets",activeTarget.id,{
      structureAccession:accession,structureSource:structureId?"RCSB PDB":"User supplied PDB",
      structureVersion:"coordinate-parser-v1 · "+structureResult.sha256.slice(0,16)
    });
    if(!updated.ok){setNotice("Structure evidence was saved, but target metadata could not be updated: "+(updated.message??"retry"));setBusy(false);return;}
    setNotice("Structure record attached to target " + activeTarget.preferred_name + " using sequence-compatible chain " + compatibleChain.chain + ". Sequence correspondence passed; biological validity and structure quality remain separate reviews.");
    setStructureText("");setStructureResult(null);await refresh();setBusy(false);
  }

  async function readPdbFile(event:ChangeEvent<HTMLInputElement>) {
    const file=event.target.files?.[0];if(!file)return;
    if(file.size>8_000_000){setNotice("PDB file exceeds the 8 MB limit.");return;}
    setFileName(file.name);setStructureText(await file.text());setStructureId("");setStructureResult(null);
  }

  return <WorkspaceShell active="Biological targets (Genes, proteins & readiness)" dataMode="supabase">
    <div className="workspace-eyebrow">DISEASE & BIOLOGY · STEP 2 OF 3</div>
    <div className="workspace-title-row"><div><h1>Biological targets</h1><p>Build one target record from disease context through source-backed identity, protein sequence and structure evidence.</p></div><span className="target-step-pill">STEP 2 · TARGET WORKSPACE</span></div>
    <div className="target-workflow-steps"><Link href="/disease-intelligence">01 Disease intelligence</Link><span className="current">02 Biological targets</span><Link href="/biological-intelligence">03 Target readiness hub</Link></div>
    <section className="target-investigation-selector"><label className="target-field">Active Disease Investigation<select value={investigationId} onChange={e=>{setInvestigationId(e.target.value);setSelection("activeInvestigationId",e.target.value);setTargetId("");setSavedTarget(null);}}><option value="">Select a saved investigation</option>{investigations.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>{selectedInvestigation&&<p>{selectedInvestigation.pathogen??"Pathogen not specified"} · {selectedInvestigation.pathogen_type}</p>}</section>
    <nav className="target-tabs" aria-label="Target workspace tabs"><button type="button" className={activeTab==="copilot"?"active":""} onClick={()=>setActiveTab("copilot")}>1. Automated Target Co-Pilot</button><button type="button" className={activeTab==="manual"?"active":""} onClick={()=>setActiveTab("manual")}>2. Manual UniProt / PDB Import</button><button type="button" className={activeTab==="readiness"?"active":""} disabled={!linkedTargets.length} onClick={()=>setActiveTab("readiness")}>3. Target Readiness, QSAR & Batch Repurposing</button></nav>
    {notice&&<div className="workspace-transfer-notice" role="status">{notice}<button onClick={()=>setNotice("")}>Dismiss</button></div>}
    {activeTab==="copilot"&&<><OutbreakDiscoveryPanel key={investigationId} investigationId={investigationId} programmeId={activeProgrammeId} initialPathogen={selectedInvestigation?.pathogen??""} initialPathogenType={selectedInvestigation?.pathogen_type??"virus"} onRegistered={()=>{void refresh(activeProgrammeId||"all");}} />
    <section className="target-panel">
      <div className="target-panel-heading"><span>A</span><div><h2>Target identity & public database import</h2><p>Start with a UniProt accession or PDB entry. Imported metadata remains editable and source-labelled.</p></div></div>
      <form onSubmit={saveTarget}>
        <label className="target-field target-wide">Linked disease investigation<select required value={investigationId} onChange={e=>setInvestigationId(e.target.value)}><option value="">Select a saved investigation</option>{investigations.map(x=><option key={x.id} value={x.id}>{x.name} · {x.disease}</option>)}</select>{selectedInvestigation&&<small>{selectedInvestigation.pathogen??"Pathogen not specified"} · {selectedInvestigation.pathogen_type}</small>}</label>
        <div className="target-import-row"><input value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder="UniProt accession (e.g. P13922) or PDB ID (e.g. 1J3I)"/><button type="button" onClick={autoFetch} disabled={busy||!identifier.trim()}>{busy?<LoaderCircle size={14} className="spin"/>:<Search size={14}/>} Auto-fetch</button></div>
        <div className="target-fields">
          <label className="target-field">Target name *<input required value={form.name} onChange={e=>setForm(p=>({...p,name:e.target.value}))} placeholder="Protein or gene product name"/></label>
          <label className="target-field">Gene symbol<input value={form.gene} onChange={e=>setForm(p=>({...p,gene:e.target.value}))} placeholder="e.g. dhfr"/></label>
          <label className="target-field">Organism *<input required value={form.organism} onChange={e=>setForm(p=>({...p,organism:e.target.value}))} placeholder="Scientific organism name"/></label>
          <label className="target-field">Variant / construct<input value={form.variant} onChange={e=>setForm(p=>({...p,variant:e.target.value}))} placeholder="e.g. Wild-type, C59R/S108N double mutant"/></label>
          <label className="target-field">Target class<input value={form.targetClass} onChange={e=>setForm(p=>({...p,targetClass:e.target.value}))} placeholder="Enzyme, receptor, transporter…"/></label>
          <label className="target-field target-wide">Biological rationale<textarea rows={3} value={form.rationale} onChange={e=>setForm(p=>({...p,rationale:e.target.value}))} placeholder="Describe the target hypothesis and supporting evidence."/></label>
        </div>
        <details className="target-advanced" open={advanced} onToggle={e=>setAdvanced((e.target as HTMLDetailsElement).open)}><summary>Advanced metadata</summary><div className="target-fields">{primaryCitation&&<div className="target-result-card"><b>Primary reference detected · will link when target is saved</b><p>{primaryCitation.title??"Publication title unavailable"}</p><small>{primaryCitation.authors??"Authors unavailable"} {primaryCitation.publicationYear??""} · {primaryCitation.journal??""}</small><p>{primaryCitation.doi?"DOI: "+primaryCitation.doi:primaryCitation.pmid?"PMID: "+primaryCitation.pmid:"Citation metadata detected"}</p></div>}
          <label className="target-field">UniProt accession<input value={form.uniprot} onChange={e=>setForm(p=>({...p,uniprot:e.target.value}))}/></label><label className="target-field">NCBI Taxonomy ID<input value={form.taxonId} onChange={e=>setForm(p=>({...p,taxonId:e.target.value}))}/></label></div></details>
        <div className="target-panel-subheading"><Dna size={16}/><div><b>Sequence validation</b><small>Sequence is stored on the target and as a linked biological evidence record.</small></div></div>
         <label className="target-field">Protein sequence (FASTA or amino-acid letters)<textarea className="target-sequence-input" rows={7} value={sequence} onChange={e=>{setSequence(e.target.value);setSequenceResult(null);}} spellCheck={false} placeholder={">Protein name | organism | accession\nMKK..."}/></label>
        <div className="target-actions"><button type="button" className="target-secondary" disabled={busy||!sequence.trim()} onClick={validateSequence}><FileCheck2 size={14}/> {busy?"Validating…":"Validate sequence"}</button><button className="workspace-primary" type="submit" disabled={busy||!sequenceResult||!form.name.trim()||!form.organism.trim()||!investigationId}>Save target & attach sequence <ArrowRight size={14}/></button></div>
      </form>
      {sequenceSummary&&<div className="target-result-card"><div className="target-result-heading"><CheckCircle2 size={17}/><b>Sequence checks passed</b><span>{sequenceSummary.length.toLocaleString()} residues</span></div><div className="target-metrics"><div><small>Residues</small><b>{sequenceSummary.length.toLocaleString()}</b></div><div><small>Ambiguous X</small><b>{sequenceSummary.ambiguousResidues}</b></div><div><small>Unique residues</small><b>{Object.values(sequenceSummary.composition).filter(n=>n>0).length}</b></div></div><div className="target-composition">{Object.entries(sequenceSummary.composition).filter(([,n])=>n>0).map(([aa,n])=><span key={aa} title={aa+": "+n}>{aa}<i style={{width:Math.max(3,n/sequenceSummary.length*100)+"%"}}/></span>)}</div><small className="target-hash">SHA-256 · {sequenceSummary.sha256}</small><p>{sequenceSummary.validation}</p></div>}
      {activeTarget&&<div className="target-panel-subheading"><CheckCircle2 size={16}/><div><b>Target saved: {activeTarget.preferred_name}</b><small>Target ID {activeTarget.id} · disease investigation linked. This target remains saved independently.</small></div><button type="button" className="target-secondary" disabled={busy} onClick={()=>{setTargetId("");setSavedTarget(null);setEditingTargetId(null);setForm(emptyForm);setSequence("");setSequenceResult(null);setStructureText("");setStructureId("");setStructureResult(null);setFileName("");setSelection("activeTargetId","");setNotice("New target form ready. The previous target remains saved.");}}>+ Add another target</button></div>}
    </section>
    </>}

    {activeTab==="manual"&&<><section className="target-panel">
      <div className="target-panel-heading"><span>A</span><div><h2>3D structure acquisition & inspection</h2><p>Retrieve an experimental PDB entry, or upload/paste legacy PDB coordinates. A parsed coordinate file is not equivalent to experimental validation.</p></div></div>
      <div className="target-structure-fetch"><input value={structureId} onChange={e=>setStructureId(e.target.value)} placeholder="PDB ID (e.g. 1J3I)"/><button type="button" onClick={retrievePdb} disabled={busy||!structureId.trim()}><Database size={14}/> Fetch from RCSB</button></div>
      <label className="target-file"><UploadCloud size={15}/> Upload .pdb file<input type="file" accept=".pdb,.ent,text/plain" onChange={readPdbFile}/>{fileName&&<small>{fileName}</small>}</label>
      <label className="target-field">PDB coordinate text<textarea className="target-sequence-input" rows={7} value={structureText} onChange={e=>{setStructureText(e.target.value);setStructureResult(null);}} spellCheck={false} placeholder="Paste PDB ATOM/HETATM records here, or fetch a PDB entry above."/></label>
      <div className="target-actions"><button type="button" className="target-secondary" disabled={busy||!structureText.trim()} onClick={inspectStructure}><FileCheck2 size={14}/> Inspect structure</button><button type="button" className="workspace-primary" disabled={busy||!structureResult?.valid||!activeTarget} onClick={attachStructure}>Attach to saved target <ArrowRight size={14}/></button></div>
      {structureText.trim()&&<div className="target-structure-viewer"><Molecule3DViewer receptorData={structureText} receptorFormat="pdb" /></div>}
      {structureResult&&<div className="target-result-card"><div className="target-result-heading"><CheckCircle2 size={17}/><b>Structure suitability summary</b><span>{structureResult.chainCount} chain(s)</span></div>{structureResult.structure_suitability&&<><p><b>{structureResult.structure_suitability.header||"PDB header not reported"}</b></p><p>Method: {structureResult.structure_suitability.experimental_method||"Not reported"} · Resolution: {structureResult.structure_suitability.resolution_angstrom??"Not reported"} Å</p><p>Missing residue annotations: {structureResult.structure_suitability.missing_residues.length} · Hetero groups: {structureResult.structure_suitability.hetero_residues.map(x=>x.residue_name+" ("+x.atom_count+")").join(", ")||"None detected"}</p><p>Co-crystallized ligands: {structureResult.structure_suitability.co_crystallized_ligands.map(x=>x.residue_name+(x.common_name?" ("+x.common_name+")":"")).join(", ")||"None detected"} · Cofactors: {structureResult.structure_suitability.cofactors.map(x=>x.residue_name+(x.common_name?" ("+x.common_name+")":"")).join(", ")||"None detected"}</p></>}<div className="target-metrics"><div><small>ATOM records</small><b>{structureResult.atomRecords.toLocaleString()}</b></div><div><small>Chains</small><b>{structureResult.chainCount}</b></div><div><small>Residues</small><b>{structureResult.chains.reduce((n,c)=>n+c.residueCount,0).toLocaleString()}</b></div></div>{structureResult.chains.map(c=><p key={c.chain}>Chain {c.chain}: {c.residueCount} residues · mean B-factor {c.meanBFactor??"not available"}</p>)}{structureResult.warnings.map(w=><p className="target-warning" key={w}>{w}</p>)}<small className="target-hash">SHA-256 · {structureResult.sha256}</small></div>}
      {!activeTarget&&<p className="target-help">Save the target and its sequence in Panel A before attaching structure evidence.</p>}
    </section>

    <section className="target-panel"><div className="target-panel-heading"><span>C</span><div><h2>Targets linked to this investigation</h2><p>Saved target records and their linked molecular evidence.</p></div></div>
      {loading?<p>Loading target records…</p>:linkedTargets.length===0?<p>No targets linked to this investigation yet.</p>:linkedTargets.map(t=><article key={t.id}><div className="target-record-main"><b>{t.preferred_name}</b><small>{t.gene_symbol??"Gene not recorded"} · {t.organism}</small><span>{records.some(r=>r.target_id===t.id&&r.record_type==="protein_sequence")?"Sequence attached":"Sequence record missing"}</span><div className="target-linked-evidence">{records.filter(r=>r.target_id===t.id).map(r=><div className="target-evidence-row" key={r.id}><span><b>{r.label}</b><small>{r.record_type.replaceAll("_"," ")} · {r.accession??"No accession"} · SHA-256 {r.sha256.slice(0,12)}…</small></span><RecordDeleteButton recordName={r.label} disabled={busy} onDelete={()=>deleteBiologicalRecord(r.id)} onError={setNotice} onDeleted={()=>{setRecords(previous=>previous.filter(item=>item.id!==r.id));setNotice("Biological evidence record deleted.");}}/></div>)}</div></div><div className="target-record-actions"><button type="button" onClick={()=>openTargetForEditing(t)}>Open / edit target</button><button type="button" onClick={()=>{setTargetId(t.id);setSavedTarget(t);setSelection("activeTargetId", t.id);}}>Select for structure attachment</button><RecordDeleteButton recordName={t.preferred_name} disabled={busy} onDelete={()=>deleteResearchRecord("targets",t.id)} onError={setNotice} onDeleted={()=>{setTargets(previous=>previous.filter(item=>item.id!==t.id));setRecords(previous=>previous.filter(item=>item.target_id!==t.id));if(targetId===t.id){setTargetId("");setSavedTarget(null);}setNotice("Target deleted.");}}/></div></article>)}
    </section></>}
    {activeTab==="readiness"&&<section className="target-panel target-readiness-workspace"><div className="target-panel-heading"><span>3</span><div><h2>Target Readiness, QSAR & Batch Repurposing</h2><p>Assess the selected saved target, run QSAR estimates and launch a repurposing screen.</p></div></div><label className="target-field">Saved target<select value={targetId} onChange={e=>{const t=linkedTargets.find(x=>x.id===e.target.value);setTargetId(e.target.value);setSavedTarget(t??null);setSelection("activeTargetId",e.target.value);}}><option value="">Select target</option>{linkedTargets.map(t=><option key={t.id} value={t.id}>{t.preferred_name} · {t.uniprot_accession??"No accession"}</option>)}</select></label>{activeTarget&&<OutbreakBatchScreening targetId={activeTarget.id} programmeId={activeProgrammeId} pathogenName={selectedInvestigation?.pathogen??""} pathogenType={selectedInvestigation?.pathogen_type??"virus"}/>}</section>}
    <div className="target-utilities"><b>Utilities</b><Link href="/sequences">Standalone sequence validator</Link><Link href="/structures">Standalone structure inspector</Link><Link href="/biological-intelligence">Open target readiness hub</Link></div>
  </WorkspaceShell>;
}

export function TargetReadinessHub() {
  const [targets,setTargets]=useState<TargetRow[]>([]);
  const [investigations,setInvestigations]=useState<Investigation[]>([]);
  const [records,setRecords]=useState<BioRecord[]>([]);
  const [query,setQuery]=useState("");
  const [notice,setNotice]=useState("");
  const [loading,setLoading]=useState(true);
  useEffect(()=>{let active=true;Promise.all([listResearchRecords("targets"),listDiseaseInvestigations(),listBiologicalRecords()]).then(([t,d,b])=>{if(!active)return;if(t.ok)setTargets(t.records as TargetRow[]);else setNotice(t.message??"Could not load targets.");if(d.ok)setInvestigations(d.records as Investigation[]);if(b.ok)setRecords(b.records as BioRecord[]);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
  const filtered=useMemo(()=>targets.filter(t=>(t.preferred_name+" "+t.gene_symbol+" "+t.organism).toLowerCase().includes(query.toLowerCase())),[targets,query]);
  return <WorkspaceShell active="Target readiness hub" dataMode="supabase">
    <div className="workspace-eyebrow">DISEASE & BIOLOGY · STEP 3 OF 3</div><div className="workspace-title-row"><div><h1>Target readiness hub</h1><p>Review disease-linked targets and the sequence and structure evidence attached to each record before entering countermeasure discovery.</p></div></div>
    <div className="target-workflow-steps"><Link href="/disease-intelligence">01 Disease intelligence</Link><Link href="/targets">02 Biological targets</Link><span className="current">03 Target readiness hub</span></div>
    {notice&&<div className="workspace-transfer-notice">{notice}</div>}
    <div className="workspace-toolbar"><div><b>{filtered.length}</b> biological targets</div><label><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search target records…"/></label></div>
    {loading?<div className="workspace-empty">Loading target readiness records…</div>:filtered.length===0?<div className="workspace-empty"><Dna size={22}/><b>No biological targets yet</b><p>Start with a saved disease investigation and add a target in the unified workspace.</p><Link className="workspace-primary" href="/disease-intelligence">Open disease intelligence <ArrowRight size={14}/></Link></div>:<div className="target-readiness-list">{filtered.map(t=>{
      const disease=investigations.find(d=>d.id===t.disease_investigation_id);
      const seq=records.find(r=>r.target_id===t.id&&r.record_type==="protein_sequence");
      const structure=records.find(r=>r.target_id===t.id&&r.record_type==="protein_structure");
      const seqOk=Boolean(seq&&seq.sha256&&t.sequence_checksum);
      const structOk=Boolean(structure&&structure.sha256&&t.structure_accession);
      return <article className="target-readiness-card" key={t.id}><div className="target-readiness-title"><div><small>{disease?.name??"Disease context not linked"}</small><h2>{t.preferred_name}</h2><p>{t.gene_symbol??"Gene not specified"} · {t.organism}</p></div><div style={{display:"flex",alignItems:"center",gap:10}}><span>{seqOk&&structOk?"Ready for review":"In progress"}</span><RecordDeleteButton recordName={t.preferred_name} onDelete={()=>deleteResearchRecord("targets",t.id)} onError={setNotice} onDeleted={()=>{setTargets(previous=>previous.filter(item=>item.id!==t.id));setRecords(previous=>previous.filter(item=>item.target_id!==t.id));setNotice("Target deleted.");}}/></div></div><div className="target-linked-evidence">{records.filter(r=>r.target_id===t.id).map(r=><div className="target-evidence-row" key={r.id}><span><b>{r.label}</b><small>{r.record_type.replaceAll("_"," ")} · {r.accession??"No accession"} · SHA-256 {r.sha256.slice(0,12)}…</small></span><RecordDeleteButton recordName={r.label} onDelete={()=>deleteBiologicalRecord(r.id)} onError={setNotice} onDeleted={()=>{setRecords(previous=>previous.filter(item=>item.id!==r.id));setNotice("Biological evidence record deleted.");}}/></div>)}</div><div className="target-checks"><div className={disease?"done":""}>{disease?<CheckCircle2 size={17}/>:<Circle size={17}/>}<span><b>Disease context</b><small>{disease?.disease??"No linked disease investigation"}</small></span></div><div className={seqOk?"done":""}>{seqOk?<CheckCircle2 size={17}/>:<Circle size={17}/>}<span><b>Sequence validated</b><small>{seq?String((seq.validation_summary as Record<string,unknown>).length??"Sequence saved")+" aa · SHA-256 "+seq.sha256.slice(0,12)+"…":"No validated sequence record"}</small></span></div><div className={structOk?"done":""}>{structOk?<CheckCircle2 size={17}/>:<Circle size={17}/>}<span><b>Structure parsed</b><small>{structure?(structure.accession??t.structure_accession)+" · "+String((structure.validation_summary as Record<string,unknown>).chainCount??"chain count unavailable")+" chain(s) · SHA-256 "+structure.sha256.slice(0,12)+"…":"No attached structure record"}</small></span></div></div><div className="target-handoff-actions"><Link href={"/targets?investigationId="+encodeURIComponent(t.disease_investigation_id??"")+"&targetId="+encodeURIComponent(t.id)}>Open / edit target <ArrowRight size={14}/></Link><Link href={"/compounds?targetId="+encodeURIComponent(t.id)+"&targetName="+encodeURIComponent(t.preferred_name)+"&structureAccession="+encodeURIComponent(t.structure_accession??"")}>Screen small-molecule drugs <ArrowRight size={14}/></Link><Link href={"/vaccine-research?targetId="+encodeURIComponent(t.id)+"&targetName="+encodeURIComponent(t.preferred_name)}>Design vaccine epitopes <ArrowRight size={14}/></Link><Link href={"/diagnostic-research?targetId="+encodeURIComponent(t.id)+"&targetName="+encodeURIComponent(t.preferred_name)}>Identify diagnostic biomarkers <ArrowRight size={14}/></Link></div></article>;
    })}</div>}
    
  </WorkspaceShell>;
}
