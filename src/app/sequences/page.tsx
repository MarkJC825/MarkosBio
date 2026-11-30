import "./sequence.css";
"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Copy, Dna, FileCheck2, ShieldAlert } from "lucide-react";

type Result = {
  valid: boolean; header: string | null; sequence: string; length: number;
  ambiguousResidues: number; composition: Record<string, number>; sha256: string;
  validation: string; method: string;
};

export default function SequenceWorkbench() {
  const [sequence, setSequence] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function validate() {
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/biology/sequence/validate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sequence })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Sequence validation failed.");
      setResult(payload as Result);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not validate sequence."); }
    finally { setBusy(false); }
  }
  return <main className="sequence-page">
    <header className="sequence-header">
      <Link href="/targets" className="sequence-back"><ArrowLeft size={15}/> Biological targets</Link>
      <div className="sequence-brand"><Dna size={20}/> MARKOS BIO <span> / SEQUENCE WORKBENCH</span></div>
    </header>
    <section className="sequence-hero">
      <div className="sequence-kicker">BIOLOGICAL DATA QUALITY</div>
      <h1>Protein sequence validator</h1>
      <p>Check FASTA formatting, amino-acid alphabet, sequence length, residue composition and a reproducible SHA-256 fingerprint before attaching a sequence to a target record.</p>
    </section>
    <section className="sequence-panel">
      <label htmlFor="protein-sequence">Protein sequence <span>FASTA header optional · one sequence per submission</span></label>
      <textarea id="protein-sequence" value={sequence} onChange={e=>setSequence(e.target.value)} placeholder={">Target protein | organism | accession\nMKK..."} spellCheck={false}/>
      <div className="sequence-actions">
        <span>Accepted: 20 standard amino acids and X for unknown residues.</span>
        <button onClick={validate} disabled={busy || !sequence.trim()}>{busy ? "Checking…" : "Validate sequence"} <FileCheck2 size={15}/></button>
      </div>
      {error && <div className="sequence-error"><ShieldAlert size={17}/>{error}</div>}
    </section>
    {result && <section className="sequence-results">
      <div className="sequence-result-title"><div><CheckCircle2 size={19}/><b>Basic sequence checks passed</b></div><span>{result.length.toLocaleString()} residues</span></div>
      {result.header && <p className="sequence-header-text">{result.header}</p>}
      <div className="sequence-metrics">
        <div><small>Sequence length</small><b>{result.length.toLocaleString()}</b></div>
        <div><small>Ambiguous X residues</small><b>{result.ambiguousResidues}</b></div>
        <div><small>Unique residue types</small><b>{Object.values(result.composition).filter(n=>n>0).length}</b></div>
      </div>
      <h2>Residue composition</h2>
      <div className="sequence-composition">{Object.entries(result.composition).filter(([,count])=>count>0).map(([residue,count])=><div key={residue}><b>{residue}</b><span>{count}</span><small>{(count/result.length*100).toFixed(1)}%</small></div>)}</div>
      <div className="sequence-hash"><small>SHA-256 · normalised uppercase sequence</small><code>{result.sha256}</code><button onClick={()=>navigator.clipboard?.writeText(result.sha256)} aria-label="Copy SHA-256"><Copy size={14}/></button></div>
      <p className="sequence-caveat">{result.validation}</p>
      <p className="sequence-method">Validation method: {result.method}</p>
    </section>}
    <footer className="sequence-footer">MARKOS BIO DISCOVERY OS · BASIC DATA VALIDATION IS NOT BIOLOGICAL VALIDATION</footer>
  </main>;
}
