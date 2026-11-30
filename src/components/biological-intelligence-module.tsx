"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Database, Dna, FileCheck2, RefreshCw, Save, Search, ShieldAlert } from "lucide-react";
import { createBiologicalRecord, listBiologicalRecords, createPathogenVariant, listPathogenVariants } from "@/app/actions/biological-records";

type RecordRow = {
  id:string; record_type:string; label:string; organism:string|null; accession:string|null;
  sha256:string; validation_method:string; created_at:string; validation_summary:Record<string,unknown>;
};
type VariantRow = {id:string;organism:string;reference_accession:string;variant_identifier:string;position:number;reference_allele:string;alternate_allele:string;evidence_class:string;source_reference:string;created_at:string};
type NucleotideResult = {valid:boolean;header:string|null;sequence:string;length:number;composition:Record<string,number>;ambiguousSymbols:number;gcPercent:number|null;containsUracil:boolean;containsThymine:boolean;sha256:string;validation:string;method:string};
type SequenceResult = {
  valid:boolean; header:string|null; sequence:string; length:number; ambiguousResidues:number;
  composition:Record<string,number>; sha256:string; validation:string; method:string;
};
type StructureResult = {
  valid:boolean; format:string; sha256:string; lineCount:number; atomRecords:number;
  hetatmRecords:number; chainCount:number; modelRecords:number; warnings:string[];
  limitations:string[]; method:string;
};

export function BiologicalIntelligenceModule() {
  const [kind,setKind]=useState<"nucleotide_sequence"|"protein_sequence"|"protein_structure">("nucleotide_sequence");
  const [content,setContent]=useState("");
  const [label,setLabel]=useState("");
  const [organism,setOrganism]=useState("");
  const [geneSymbol,setGeneSymbol]=useState("");
  const [accession,setAccession]=useState("");
  const [sourceName,setSourceName]=useState("");
  const [sourceVersion,setSourceVersion]=useState("");
  const [sourceUrl,setSourceUrl]=useState("");
  const [investigationId,setInvestigationId]=useState("");
  const [targetId,setTargetId]=useState("");
  const [nucleotideResult,setNucleotideResult]=useState<NucleotideResult|null>(null);
  const [sequenceResult,setSequenceResult]=useState<SequenceResult|null>(null);
  const [structureResult,setStructureResult]=useState<StructureResult|null>(null);
  const [records,setRecords]=useState<RecordRow[]>([]);
  const [variants,setVariants]=useState<VariantRow[]>([]);
  const [variantForm,setVariantForm]=useState({diseaseInvestigationId:"",organism:"",geneSymbol:"",referenceAccession:"",genomeAssembly:"",variantIdentifier:"",position:"",referenceAllele:"",alternateAllele:"",consequence:"",evidenceClass:"unassessed",sourceReference:"",notes:""});
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");

  async function refresh() {
    const result=await listBiologicalRecords();
    if(result.ok) setRecords(result.records as RecordRow[]);
    else setNotice(result.message);
    const variantResult=await listPathogenVariants();
    if(variantResult.ok) setVariants(variantResult.records as VariantRow[]);
    else setNotice(variantResult.message);
  }
  useEffect(()=>{void refresh();},[]);

  function changeKind(next:"nucleotide_sequence"|"protein_sequence"|"protein_structure") {
    setKind(next);setContent("");setNucleotideResult(null);setSequenceResult(null);setStructureResult(null);setNotice("");
  }

  async function validate(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setBusy(true);setNotice("");setNucleotideResult(null);setSequenceResult(null);setStructureResult(null);
    try {
      const endpoint=kind==="nucleotide_sequence"?"/api/biology/nucleotide/validate":kind==="protein_sequence"?"/api/biology/sequence/validate":"/api/biology/structure/validate";
      const response=await fetch(endpoint,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(kind==="protein_structure"?{pdb:content}:{sequence:content})
      });
      const payload=await response.json();
      if(!response.ok) throw new Error(payload.error||"Biological input validation failed.");
      if(kind==="nucleotide_sequence") setNucleotideResult(payload as NucleotideResult);
      else if(kind==="nucleotide_sequence") setNucleotideResult(payload as NucleotideResult);
      else if(kind==="protein_sequence") setSequenceResult(payload as SequenceResult);
      else setStructureResult(payload as StructureResult);
      setNotice("Input checks completed. Review the limitations before saving the record.");
    } catch(error) {
      setNotice(error instanceof Error?error.message:"Could not validate the input.");
    } finally {setBusy(false);}
  }

  async function saveRecord() {
    const result=nucleotideResult||sequenceResult||structureResult;
    if(!result) return;
    setBusy(true);setNotice("");
    const saved=await createBiologicalRecord({
      recordType:kind,label:label.trim()||accession.trim()||"Unlabelled biological input",
      organism,geneSymbol,accession,sourceName,sourceVersion,sourceUrl,
      diseaseInvestigationId:investigationId.trim()||undefined,
      targetId:targetId.trim()||undefined,
      contentText:content,sha256:result.sha256,validationMethod:result.method,
      validationSummary:result as unknown as Record<string,unknown>
    });
    setBusy(false);
    if(!saved.ok){setNotice(saved.message);return;}
    setNotice("Validated biological input saved to the MARKOS BIO database.");
    setContent("");setNucleotideResult(null);setSequenceResult(null);setStructureResult(null);setLabel("");
    await refresh();
  }

  const filtered=records.filter(row=>(row.label+" "+row.organism+" "+row.accession+" "+row.record_type).toLowerCase().includes(query.toLowerCase()));
  const activeResult=nucleotideResult||sequenceResult||structureResult;
  return <main className="biology-page">
    <header className="biology-header">
      <Link href="/disease-intelligence"><ArrowLeft size={15}/> Disease intelligence</Link>
      <div><Dna size={19}/> MARKOS BIO <span>/ BIOLOGICAL INTELLIGENCE</span></div>
    </header>
    <section className="biology-hero">
      <small>PHASE 2 · BIOLOGICAL INTELLIGENCE</small>
      <h1>Biological data workbench</h1>
      <p>Validate, fingerprint and persist pathogen or target protein inputs. Link each sequence or structure to a disease investigation or biological target, with source provenance and explicit validation limits.</p>
    </section>
    <section className="biology-panel">
      <div className="biology-tabs">
        <button className={kind==="nucleotide_sequence"?"active":""} onClick={()=>changeKind("nucleotide_sequence")}><Dna size={15}/> Genome / nucleotide</button>
        <button className={kind==="protein_sequence"?"active":""} onClick={()=>changeKind("protein_sequence")}><Dna size={15}/> Protein sequence</button>
        <button className={kind==="protein_structure"?"active":""} onClick={()=>changeKind("protein_structure")}><FileCheck2 size={15}/> Protein structure (PDB)</button>
      </div>
      <form onSubmit={validate}>
        <label className="biology-input-label">{kind==="protein_structure"?"PDB coordinate text":kind==="protein_sequence"?"FASTA / amino-acid sequence":"FASTA / DNA or RNA nucleotide sequence"}
          <textarea required value={content} onChange={e=>{setContent(e.target.value);setSequenceResult(null);setStructureResult(null);}} spellCheck={false}
            placeholder={kind==="protein_sequence"?">Protein name | organism | accession\nMKK...":"HEADER    EXAMPLE\nATOM      1  N   ALA A   1      11.104  13.207   9.123  1.00 20.00           N\nEND"}/>
        </label>
        <div className="biology-form-grid">
          <label>Record label<input value={label} onChange={e=>setLabel(e.target.value)} placeholder="e.g. PfDHFR reference sequence"/></label>
          <label>Organism<input value={organism} onChange={e=>setOrganism(e.target.value)} placeholder="Scientific organism name"/></label>
          <label>Gene symbol<input value={geneSymbol} onChange={e=>setGeneSymbol(e.target.value)} placeholder="e.g. dhfr"/></label>
          <label>Accession<input value={accession} onChange={e=>setAccession(e.target.value)} placeholder="UniProt / PDB / partner ID"/></label>
          <label>Source database<input value={sourceName} onChange={e=>setSourceName(e.target.value)} placeholder="UniProt, PDB, AlphaFold DB…"/></label>
          <label>Source version<input value={sourceVersion} onChange={e=>setSourceVersion(e.target.value)} placeholder="Release, entry version or retrieval date"/></label>
          <label className="wide">Source URL<input value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)} placeholder="https://…"/></label>
          <label>Disease investigation UUID<input value={investigationId} onChange={e=>setInvestigationId(e.target.value)} placeholder="Optional linked investigation"/></label>
          <label>Biological target UUID<input value={targetId} onChange={e=>setTargetId(e.target.value)} placeholder="Optional linked target"/></label>
        </div>
        <button className="biology-primary" type="submit" disabled={busy||!content.trim()}>{busy?"Validating…":"Validate input"} <FileCheck2 size={15}/></button>
      </form>
    </section>
    {notice&&<div className="biology-notice" role="status">{notice}</div>}
    {activeResult&&<section className="biology-results">
      <div className="biology-result-head"><div><CheckCircle2 size={18}/><b>Input validation complete</b></div><span>SHA-256 {activeResult.sha256.slice(0,20)}…</span></div>
      {nucleotideResult&&<><div className="biology-metrics"><div><small>Nucleotides</small><b>{nucleotideResult.length.toLocaleString()}</b></div><div><small>GC content</small><b>{nucleotideResult.gcPercent===null?"N/A":nucleotideResult.gcPercent+"%"}</b></div><div><small>Ambiguous symbols</small><b>{nucleotideResult.ambiguousSymbols}</b></div></div><p>{nucleotideResult.validation}</p></>}\n      {nucleotideResult&&<><div className="biology-metrics"><div><small>Nucleotides</small><b>{nucleotideResult.length.toLocaleString()}</b></div><div><small>GC content</small><b>{nucleotideResult.gcPercent===null?"N/A":nucleotideResult.gcPercent+"%"}</b></div><div><small>Ambiguous symbols</small><b>{nucleotideResult.ambiguousSymbols}</b></div></div><p>{nucleotideResult.validation}</p></>}\n      {nucleotideResult&&<><div className="biology-metrics"><div><small>Nucleotides</small><b>{nucleotideResult.length.toLocaleString()}</b></div><div><small>GC content</small><b>{nucleotideResult.gcPercent===null?"N/A":nucleotideResult.gcPercent+"%"}</b></div><div><small>Ambiguous symbols</small><b>{nucleotideResult.ambiguousSymbols}</b></div></div><p>{nucleotideResult.validation}</p></>}
      {sequenceResult&&<><div className="biology-metrics"><div><small>Residues</small><b>{sequenceResult.length.toLocaleString()}</b></div><div><small>Ambiguous X</small><b>{sequenceResult.ambiguousResidues}</b></div><div><small>Residue types</small><b>{Object.values(sequenceResult.composition).filter(x=>x>0).length}</b></div></div><p>{sequenceResult.validation}</p></>}
      {structureResult&&<><div className="biology-metrics"><div><small>Atoms</small><b>{structureResult.atomRecords.toLocaleString()}</b></div><div><small>Chains</small><b>{structureResult.chainCount}</b></div><div><small>Coordinate lines</small><b>{structureResult.lineCount.toLocaleString()}</b></div></div>{structureResult.warnings.map(w=><p key={w} className="biology-warning">{w}</p>)}{structureResult.limitations.map(w=><p key={w}>{w}</p>)}</>}
      <button className="biology-primary" onClick={saveRecord} disabled={busy}><Save size={15}/> {busy?"Saving…":"Save validated input to Supabase"}</button>
    </section>}
    <section className="biology-records">
      <div className="biology-records-head"><div><h2>Persisted biological records</h2><p>Organisation-scoped records stored in the MARKOS BIO database.</p></div><span><Database size={15}/> {records.length} records</span></div>
      <label className="biology-search"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search records…"/></label>
      {filtered.length===0?<div className="biology-empty"><RefreshCw size={19}/><b>No biological records found</b><p>Validate and save a protein sequence or structure to create the first record.</p></div>:
        filtered.map(row=><article className="biology-record" key={row.id}><div><small>{row.record_type.replaceAll("_"," ")} · {row.organism||"Organism not specified"}</small><b>{row.label}</b><span>{row.accession||"No accession"} · SHA-256 {row.sha256.slice(0,16)}…</span></div><time>{new Date(row.created_at).toLocaleDateString()}</time></article>)}
    </section>
    <section className="biology-records">
      <div className="biology-records-head"><div><h2>Pathogen variant evidence register</h2><p>Curate source-backed genomic variants linked to a disease investigation. This is not live genomic surveillance.</p></div><span>{variants.length} variants</span></div>
      <form className="biology-variant-form" onSubmit={async event=>{
        event.preventDefault();setBusy(true);setNotice("");
        const result=await createPathogenVariant({...variantForm,position:Number(variantForm.position)});
        setBusy(false);
        if(!result.ok){setNotice(result.message);return;}
        setVariantForm({diseaseInvestigationId:"",organism:"",geneSymbol:"",referenceAccession:"",genomeAssembly:"",variantIdentifier:"",position:"",referenceAllele:"",alternateAllele:"",consequence:"",evidenceClass:"unassessed",sourceReference:"",notes:""});
        setNotice("Source-backed pathogen variant saved.");await refresh();
      }}>
        <label>Disease investigation UUID *<input required value={variantForm.diseaseInvestigationId} onChange={e=>setVariantForm(p=>({...p,diseaseInvestigationId:e.target.value}))} placeholder="UUID from Disease Intelligence"/></label>
        <label>Organism *<input required value={variantForm.organism} onChange={e=>setVariantForm(p=>({...p,organism:e.target.value}))} placeholder="Pathogen scientific name"/></label>
        <label>Gene / locus<input value={variantForm.geneSymbol} onChange={e=>setVariantForm(p=>({...p,geneSymbol:e.target.value}))}/></label>
        <label>Reference accession *<input required value={variantForm.referenceAccession} onChange={e=>setVariantForm(p=>({...p,referenceAccession:e.target.value}))} placeholder="Reference genome accession"/></label>
        <label>Genome assembly<input value={variantForm.genomeAssembly} onChange={e=>setVariantForm(p=>({...p,genomeAssembly:e.target.value}))} placeholder="Assembly / reference version"/></label>
        <label>Variant identifier *<input required value={variantForm.variantIdentifier} onChange={e=>setVariantForm(p=>({...p,variantIdentifier:e.target.value}))} placeholder="HGVS or source identifier"/></label>
        <label>Coordinate position *<input required type="number" min="1" step="1" value={variantForm.position} onChange={e=>setVariantForm(p=>({...p,position:e.target.value}))}/></label>
        <label>Reference allele *<input required value={variantForm.referenceAllele} onChange={e=>setVariantForm(p=>({...p,referenceAllele:e.target.value}))}/></label>
        <label>Alternate allele *<input required value={variantForm.alternateAllele} onChange={e=>setVariantForm(p=>({...p,alternateAllele:e.target.value}))}/></label>
        <label>Consequence<input value={variantForm.consequence} onChange={e=>setVariantForm(p=>({...p,consequence:e.target.value}))} placeholder="Reported consequence"/></label>
        <label>Evidence classification<select value={variantForm.evidenceClass} onChange={e=>setVariantForm(p=>({...p,evidenceClass:e.target.value}))}>{["unassessed","reported","literature_supported","computational_hypothesis","experimentally_observed","independently_replicated"].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="wide">Source reference *<input required value={variantForm.sourceReference} onChange={e=>setVariantForm(p=>({...p,sourceReference:e.target.value}))} placeholder="DOI, publication, accession record or official dataset URL"/></label>
        <label className="wide">Notes<textarea rows={2} value={variantForm.notes} onChange={e=>setVariantForm(p=>({...p,notes:e.target.value}))}/></label>
        <button className="biology-primary" type="submit" disabled={busy}>{busy?"Saving…":"Save variant record"}</button>
      </form>
      {variants.map(row=><article className="biology-record" key={row.id}><div><small>{row.organism} · {row.reference_accession}</small><b>{row.variant_identifier}</b><span>Position {row.position}: {row.reference_allele} → {row.alternate_allele} · {row.evidence_class} · {row.source_reference}</span></div><time>{new Date(row.created_at).toLocaleDateString()}</time></article>)}
    </section>
    <footer className="biology-footer"><ShieldAlert size={14}/> Basic input integrity checks do not establish sequence identity, biological function, structural quality, target validity or suitability for downstream experiments.</footer>
  </main>;
}
