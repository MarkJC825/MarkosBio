"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity, ArrowLeft, ArrowRight, Beaker, BookOpen, CheckCircle2, ChevronDown,
  CircleAlert, ClipboardList, Database, Dna, Download, FlaskConical, Microscope,
  RefreshCw, Save, ShieldCheck, Sparkles
} from "lucide-react";
import { createBiologicalRecord } from "@/app/actions/biological-records";
import { submitIedbMhcPrediction, getIedbMhcResult } from "@/app/actions/iedb-immunoinformatics";
import { saveMolecularAnalysis } from "@/app/molecules/actions";
import { initializePhaseFiveDemo, linkPhaseFiveBiologicalRecord, persistPhaseFiveIedbSubmission, updatePhaseFiveIedbResult, reviewPhaseFiveIedbResult, loadPhaseFiveDemoState } from "@/app/actions/phase-five-demo";
import "./outbreak-demo.css";

const nucleotideExample = ">NOVA-26-SIMULATED-GENOME-FRAGMENT\n" +
  "ATGACCTACGGTACCAAGTTCGATGCTAACGGTATCGACTTCGGTACCAAGATCGCTGGT" +
  "AACGTTGACCTGAACGGTATCGACTACGGTGCTAACATCGGTACCAAGTTCGATGCTAAC" +
  "GGTATCGACTTCGGTACCAAGATCGCTGGT AACGTTGACCTGAACGGTATCGACTACGGTGCTAACATCGGTACCAAGTTCGATGCTAAC";

const proteinExample = ">NOVA-26-SIMULATED-ANTIGEN-X | synthetic demonstration sequence\n" +
  "MSTNPKPQRKTKRNTNRRPQDVKFPGGGQIVGGVLTYVQKQGDLTQKLEKLAEAGADVVVV" +
  "DSSGKSNQKQLAEAGADVVVVNTKDGKSTLQKLEKLAEAGADVVVVDSNGKSTLQKLEKLA" +
  "EAGADVVVVNTKDGKSTLQKLEKLAEAGADVVVV";

type SequenceResult = {
  valid: boolean; sequence: string; length: number; sha256: string; method: string;
  gcPercent?: number | null; ambiguousSymbols?: number; ambiguousResidues?: number;
  composition?: Record<string, number>; validation: string;
};
type IedbResultTable = {
  type: string;
  columns: { name: string; displayName: string; description: string; dataType: string; source: string; hidden: boolean }[];
  rows: unknown[][];
};
function findIedbColumn(columns: IedbResultTable["columns"], kind: "peptide" | "rank" | "position" | "allele" | "score" | "affinity", method = "netmhcpan_el") {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const fields = columns.map(column => ({ name: normalize(column.name), display: normalize(column.displayName) }));
  const exact = (candidate: string) => fields.findIndex(field => field.name === candidate || field.display === candidate);
  if (kind === "peptide") { for (const candidate of ["peptide", "peptide_sequence", "sequence"]) { const index = exact(candidate); if (index >= 0) return index; } return -1; }
  if (kind === "rank") {
    const predictor = normalize(method);
    for (const candidate of [predictor + "_percentile", "binding_" + predictor + "_percentile", "median_percentile", "percentile", "percentile_rank", "binding_percentile"]) { const index = exact(candidate); if (index >= 0) return index; }
    return fields.findIndex(field => /(^|_)percentile($|_)/.test(field.name) || /(^|_)percentile($|_)/.test(field.display));
  }
  if (kind === "position") { for (const candidate of ["start", "position", "start_position", "peptide_start"]) { const index = exact(candidate); if (index >= 0) return index; } return -1; }
  if (kind === "allele") { for (const candidate of ["allele", "hla_allele"]) { const index = exact(candidate); if (index >= 0) return index; } return fields.findIndex(field => /(^|_)allele($|_)/.test(field.name)); }
  if (kind === "score") { const predictor = normalize(method); for (const candidate of [predictor + "_score", "binding_" + predictor + "_score", "score", "el_score", "prediction_score"]) { const index = exact(candidate); if (index >= 0) return index; } return -1; }
  return fields.findIndex(field => /ic50|affinity/.test(field.name + " " + field.display));
}

type ChemistryResult = {
  submitted_smiles: string; canonical_isomeric_smiles: string; canonical_smiles: string;
  inchi: string | null; inchikey: string | null; formula: string;
  descriptors: Record<string, number>;
  standardisation: { rdkit_version: string; standardisation_pipeline: string; warning: string };
  input_sha256: string; service_version: string;
};

const simulatedCases = [3, 5, 8, 13, 21, 34, 48, 66, 85, 107, 128, 151, 177, 204];
const simulatedAdmissions = [0, 1, 1, 2, 3, 5, 7, 9, 12, 15, 18, 22, 26, 31];

export default function OutbreakDemonstrationPage() {
  const [windowDays, setWindowDays] = useState(14);
  const [nucleotide, setNucleotide] = useState(nucleotideExample);
  const [nucleotideResult, setNucleotideResult] = useState<SequenceResult | null>(null);
  const [protein, setProtein] = useState(proteinExample);
  const [proteinResult, setProteinResult] = useState<SequenceResult | null>(null);
  const [programmeId, setProgrammeId] = useState("");
  const [investigationId, setInvestigationId] = useState("");
  const [proteinRecordId, setProteinRecordId] = useState("");
  const [investigationBusy, setInvestigationBusy] = useState(false);
  const [sequenceBusy, setSequenceBusy] = useState(false);
  const [molecularBusy, setMolecularBusy] = useState(false);
  const [iedbBusy, setIedbBusy] = useState(false);
  const [iedbPolling, setIedbPolling] = useState(false);
  const [iedbPollStartedAt, setIedbPollStartedAt] = useState<number | null>(null);
  const [iedbPollTimedOut, setIedbPollTimedOut] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [chemistrySmiles, setChemistrySmiles] = useState("CCO");
  const [chemistryResult, setChemistryResult] = useState<ChemistryResult | null>(null);
  const [iedbClass, setIedbClass] = useState<"mhc_i_binding" | "mhc_ii_binding">("mhc_i_binding");
  const [alleles, setAlleles] = useState("HLA-A*02:01");
  const [peptideMin, setPeptideMin] = useState("9");
  const [peptideMax, setPeptideMax] = useState("9");
  const [iedbJob, setIedbJob] = useState<{
    resultId: string; pipelineId: string; toolName: string; toolVersion: string;
    analysisType: string; inputSequenceSha256: string; toolParameters: Record<string, unknown>;
    alleles: string;
  } | null>(null);
  const [iedbStatus, setIedbStatus] = useState("");
  const [iedbPayload, setIedbPayload] = useState<unknown>(null);
  const [iedbTables, setIedbTables] = useState<IedbResultTable[]>([]);
  const [iedbSaved, setIedbSaved] = useState(false);
  const [chemistrySaved, setChemistrySaved] = useState(false);
  const [programmeName, setProgrammeName] = useState("");
  const [initializing, setInitializing] = useState(true);

  const cases = useMemo(() => simulatedCases.slice(-windowDays), [windowDays]);
  const admissions = useMemo(() => simulatedAdmissions.slice(-windowDays), [windowDays]);
  const maxCases = Math.max(...cases);
  const totalCases = cases.reduce((a, b) => a + b, 0);
  const totalAdmissions = admissions.reduce((a, b) => a + b, 0);
  const peptideTables = iedbTables.filter(table => table.type === "peptide_table");
  const inputTables = iedbTables.filter(table => table.type === "input_sequence_table");
  const supportingTables = iedbTables.filter(table => !["peptide_table", "input_sequence_table"].includes(table.type));
  const peptideRowCount = peptideTables.reduce((total, table) => total + table.rows.length, 0);
  useEffect(() => {
    if (!iedbJob || iedbStatus === "done" || iedbStatus === "error" || iedbStatus === "failed" || iedbPollTimedOut) return;
    let active = true;
    let inFlight = false;
    const started = iedbPollStartedAt ?? Date.now();
    if (iedbPollStartedAt === null) setIedbPollStartedAt(started);
    setIedbPolling(true);
    const tick = async () => {
      if (!active || inFlight) return;
      if (Date.now() - started >= 30 * 60 * 1000) {
        setIedbPollTimedOut(true); setIedbPolling(false);
        setNotice("Automatic IEDB polling paused after 30 minutes. Your job is retained. Select Retrieve result to resume checks.");
        return;
      }
      inFlight = true;
      try {
        const result = await getIedbMhcResult(iedbJob.resultId);
        if (!active) return;
        if (!result.ok) { setError(result.message ?? "Could not check IEDB status. Automatic polling will retry."); return; }
        const persisted = await updatePhaseFiveIedbResult({ resultId: iedbJob.resultId, status: result.status, payload: result.payload as Record<string, unknown> });
        if (!active) return;
        if (!persisted.ok) { setError(persisted.message); return; }
        setIedbPayload(result.payload); setIedbTables(result.tables ?? []);
        const status = String(result.status).toLowerCase(); setIedbStatus(status);
        if (status === "done") setNotice("IEDB prediction completed automatically. Review the peptide-level results before saving.");
        else if (status === "error" || status === "failed") setError(result.message ?? "IEDB reported a terminal prediction error. Review the raw response before submitting a corrected job.");
        else setNotice("IEDB is still processing. Last checked " + new Date().toLocaleTimeString() + ". Automatic checks continue every 5 seconds.");
      } catch {
        if (active) setError("Temporary connection problem while checking IEDB. Automatic polling will retry.");
      } finally { inFlight = false; }
    };
    void tick();
    const timer = setInterval(() => void tick(), 5000);
    return () => { active = false; clearInterval(timer); setIedbPolling(false); };
  }, [iedbJob?.resultId, iedbStatus, iedbPollStartedAt, iedbPollTimedOut]);


  useEffect(() => {
    let active = true;
    async function restore() {
      setInitializing(true);
      const initialized = await initializePhaseFiveDemo();
      if (!active) return;
      if (!initialized.ok) { setError(initialized.message); setInitializing(false); return; }
      setProgrammeId(initialized.programme.id);
      setProgrammeName(initialized.programme.name);
      setInvestigationId(initialized.investigation.id);
      const state = await loadPhaseFiveDemoState();
      if (!active) return;
      if (!state.ok) { setError(state.message); setInitializing(false); return; }
      if (state.initialized) {
        const sequence = state.sequences[0];
        if (sequence) setProteinRecordId(sequence.id);
        // Historical IEDB jobs remain persisted in the programme, but are not
        // silently attached to a fresh demo session. A result appears only after
        // the researcher explicitly submits and retrieves that job.
      }
      if (active) setInitializing(false);
    }
    void restore();
    return () => { active = false; };
  }, []);

  async function validateSequence(kind: "nucleotide" | "protein") {
    setError(""); setNotice("");
    const isProtein = kind === "protein";
    const input = isProtein ? protein : nucleotide;
    const endpoint = isProtein ? "/api/biology/sequence/validate" : "/api/biology/nucleotide/validate";
    if (isProtein) {
      setProteinResult(null);
      setProteinRecordId("");
      setIedbJob(null);
      setIedbStatus("");
      setIedbPayload(null);
      setIedbTables([]);
      setIedbSaved(false);
    } else setNucleotideResult(null);
    setSequenceBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sequence: input }), cache: "no-store"
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Sequence validation failed.");
      if (isProtein) setProteinResult(payload as SequenceResult);
      else setNucleotideResult(payload as SequenceResult);
      setNotice(isProtein
        ? "Protein input passed the deployed amino-acid alphabet and formatting checks."
        : "Nucleotide input passed the deployed IUPAC alphabet and formatting checks.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The sequence validator could not complete the request.");
    } finally { setSequenceBusy(false); }
  }

  async function saveInvestigation() {
    setError(""); setNotice(""); setInvestigationBusy(true);
    const result = await initializePhaseFiveDemo();
    setInvestigationBusy(false);
    if (!result.ok) { setError(result.message); return; }
    setProgrammeId(result.programme.id);
    setProgrammeName(result.programme.name);
    setInvestigationId(result.investigation.id);
    setNotice("NOVA-26 programme, disease investigation and governance charter are persisted and linked in the MARKOS BIO workspace.");
  }

  async function saveProteinRecord() {
    if (!proteinResult?.valid || sequenceBusy || proteinRecordId || !programmeId || !investigationId) return;
    setError(""); setNotice(""); setSequenceBusy(true);
    try {
      const result = await createBiologicalRecord({
        recordType: "protein_sequence",
        label: "NOVA-26 simulated antigen X (synthetic example sequence)",
        organism: "NOVA-26 (fictional organism; simulated)",
        accession: "SYNTHETIC-DEMO-ANTIGEN-X",
        sourceName: "MARKOS BIO Phase 5 synthetic demonstration",
        sourceVersion: "phase5-demo-v1",
        diseaseInvestigationId: investigationId || undefined,
        programmeId: programmeId || undefined,
        contentText: ">NOVA-26-SIMULATED-ANTIGEN-X\n" + proteinResult.sequence,
        sha256: proteinResult.sha256,
        validationMethod: proteinResult.method,
        validationSummary: { ...proteinResult, evidenceClass: "synthetic_example", interpretation: "Alphabet and formatting validation only; this artificial sequence is not a pathogen reference or vaccine antigen." }
      });
      if (!result.ok) {
        setError(result.message ?? "The database rejected the sequence record. Please retry.");
        return;
      }
      const row = result.record as { id: string };
      const linked = await linkPhaseFiveBiologicalRecord({ biologicalRecordId: row.id, programmeId, investigationId });
      if (!linked.ok) { setError(linked.message); return; }
      setProteinRecordId(row.id);
      setNotice("Synthetic protein sequence saved, versioned, audited and linked to the NOVA-26 programme and investigation.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unknown save error.";
      setError("Sequence save did not complete: " + message + " Please retry. If this continues, share this message with support.");
    } finally {
      setSequenceBusy(false);
    }
  }

  async function runIedb() {
    if (!proteinRecordId) { setError("Save the validated synthetic protein record before submitting an IEDB job."); return; }
    setError(""); setNotice(""); setIedbJob(null); setIedbPollStartedAt(null); setIedbPollTimedOut(false); setIedbStatus("submitting"); setIedbPayload(null); setIedbTables([]); setIedbSaved(false); setIedbBusy(true);
    const result = await submitIedbMhcPrediction({
      biologicalRecordId: proteinRecordId, analysisType: iedbClass, alleles,
      peptideLengthMin: Number(peptideMin), peptideLengthMax: Number(peptideMax)
    });
    setIedbBusy(false);
    if (!result.ok) { setError(result.message ?? "IEDB submission failed."); return; }
    setIedbJob(result);
    setIedbStatus("pending");
    setIedbPollStartedAt(Date.now());
    setIedbPollTimedOut(false);
    const persisted = await persistPhaseFiveIedbSubmission({
      programmeId, investigationId, biologicalRecordId: proteinRecordId,
      analysisType: result.analysisType as "mhc_i_binding" | "mhc_ii_binding",
      toolName: result.toolName, toolVersion: result.toolVersion,
      pipelineId: result.pipelineId, resultId: result.resultId, alleles: result.alleles,
      inputSequenceSha256: result.inputSequenceSha256,
      toolParameters: result.toolParameters, submittedPayload: result.submissionPayload as Record<string, unknown>
    });
    if (!persisted.ok) { setError(persisted.message); return; }
    setNotice("IEDB accepted the request. Its provenance is saved, and MARKOS BIO is checking automatically every 5 seconds.");
  }

  async function retrieveIedb() {
    if (!iedbJob) return;
    setIedbPollTimedOut(false); setIedbPollStartedAt(Date.now());
    setError(""); setIedbBusy(true);
    const result = await getIedbMhcResult(iedbJob.resultId);
    setIedbBusy(false);
    if (!result.ok) { setError(result.message ?? "Could not retrieve the IEDB result."); return; }
    const persisted = await updatePhaseFiveIedbResult({ resultId: iedbJob.resultId, status: result.status, payload: result.payload as Record<string, unknown> });
    if (!persisted.ok) { setError(persisted.message); return; }
    setIedbPayload(result.payload);
    setIedbTables(result.tables ?? []);
    setIedbStatus(result.status);
    setNotice(result.status === "done" ? "IEDB returned a completed prediction payload. Review it before saving." : result.status === "error" || result.status === "failed" ? "IEDB reported a terminal prediction error. Review the technical response." : "IEDB status: " + result.status + ". Automatic checks continue every 5 seconds.");
  }

  async function saveIedbResult() {
    if (!iedbJob || !iedbPayload || iedbStatus !== "done" || peptideTables.length === 0) return;
    setError(""); setIedbBusy(true);
    const result = await reviewPhaseFiveIedbResult({ resultId: iedbJob.resultId, decision: "reviewed" });
    setIedbBusy(false);
    if (!result.ok) { setError(result.message); return; }
    setIedbSaved(true);
    setNotice("Completed IEDB prediction marked as reviewed. The original job, raw output, parameters and sequence provenance remain preserved.");
  }

  async function runChemistry() {
    setError(""); setNotice(""); setChemistryResult(null); setChemistrySaved(false); setMolecularBusy(true);
    try {
      const response = await fetch("/api/chemistry/standardise", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ smiles: chemistrySmiles, include_2d: true }), cache: "no-store"
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || payload.detail || "Molecular analysis failed.");
      setChemistryResult(payload as ChemistryResult);
      setNotice("The deployed RDKit cheminformatics service returned a molecular standardisation and descriptor result.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The molecular informatics service could not be reached.");
    } finally { setMolecularBusy(false); }
  }

  async function saveChemistry() {
    if (!chemistryResult) return;
    setError(""); setMolecularBusy(true);
    const result = await saveMolecularAnalysis(chemistryResult.submitted_smiles);
    setMolecularBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setChemistrySaved(true);
    setNotice("The reference molecule and its RDKit analysis were saved to the research workspace. This is an engine demonstration, not a countermeasure claim.");
  }

  function downloadScenario() {
    const payload = {
      scenario: "NOVA-26 hypothetical respiratory outbreak",
      label: "SIMULATED EXAMPLE DATA — NOT A REAL OUTBREAK",
      version: "phase5-demo-v1",
      casesByDay: simulatedCases, admissionsByDay: simulatedAdmissions,
      note: "All epidemiological values and biological sequences are synthetic. Engine outputs are only those returned live by the deployed validators, RDKit service and IEDB API."
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "markos-bio-nova26-simulated-scenario.json"; a.click(); URL.revokeObjectURL(url);
  }

  return <main className="outbreak-page">
    <header className="outbreak-header">
      <Link href="/" className="outbreak-back"><ArrowLeft size={15}/> Research workspace</Link>
      <div className="outbreak-brand">MARKOS BIO <span>/ FLAGSHIP DEMONSTRATION</span></div>
      <span className="outbreak-live"><span/> SIMULATION MODE</span>
    </header>

    <section className="outbreak-hero">
      <div className="outbreak-kicker"><Activity size={15}/> PHASE 5 · END-TO-END RESEARCH SCENARIO</div>
      <h1>From outbreak signal to research evidence.</h1>
      <p>Explore a fictional respiratory outbreak and follow its research questions through disease intelligence, biological validation, computational analysis and countermeasure evidence workflows.</p>
      <div className="outbreak-warning"><CircleAlert size={17}/><div><b>SIMULATED SCENARIO — NOT A REAL OUTBREAK</b><span>All case counts, admissions, organism names and sequence inputs on this page are synthetic examples. No live surveillance feed is connected.</span></div></div>
      <div className="outbreak-hero-actions">
        <button onClick={downloadScenario}><Download size={15}/> Download scenario data</button>
        <Link href="/research-reporting">Open research portfolio report <ArrowRight size={14}/></Link>
      </div>
    </section>

    {(notice || error) && <div className={error ? "outbreak-alert error" : "outbreak-alert"} role={error ? "alert" : "status"}>{error ? <CircleAlert size={16}/> : <CheckCircle2 size={16}/>} {error || notice}</div>}

    <section className="outbreak-section">
      <div className="outbreak-section-heading"><div><small>01 / DISEASE INTELLIGENCE</small><h2>Hypothetical outbreak brief</h2></div><BookOpen size={20}/></div>
      <div className="outbreak-grid outbreak-brief-grid">
        <article className="outbreak-stat"><small>Scenario identifier</small><b>NOVA-26</b><span>Fictional respiratory pathogen</span></article>
        <article className="outbreak-stat"><small>Simulated cases</small><b>{totalCases.toLocaleString()}</b><span>Across the selected {windowDays}-day window</span></article>
        <article className="outbreak-stat"><small>Simulated admissions</small><b>{totalAdmissions.toLocaleString()}</b><span>Not observed clinical data</span></article>
        <article className="outbreak-stat"><small>Evidence classification</small><b>Example data</b><span>No real-world source or confidence claim</span></article>
      </div>
      <div className="outbreak-chart-panel">
        <div className="outbreak-chart-head"><div><b>Illustrative epidemic curve</b><span>Simulated reported cases by day</span></div><label>Window <select value={windowDays} onChange={e=>setWindowDays(Number(e.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option></select></label></div>
        <div className="outbreak-bars">{cases.map((value,index)=><div className="outbreak-bar-col" key={index}><b>{value}</b><div className="outbreak-bar-track"><i style={{height: Math.max(4, value / maxCases * 100) + "%"}}/></div><small>D{simulatedCases.length - cases.length + index + 1}</small></div>)}</div>
        <p className="outbreak-chart-note">Illustrative trend only. This curve is hard-coded example data and is not an epidemiological estimate, forecast or alert.</p>
      </div>
      <div className="outbreak-action-row"><div><b>Persist this demonstration investigation?</b><span>Creates or restores the NOVA-26 programme, investigation and governance charter in your organisation's MARKOS BIO workspace.</span></div><button onClick={saveInvestigation} disabled={investigationBusy || !!investigationId || initializing}>{initializing ? "Restoring programme…" : investigationBusy ? "Saving…" : investigationId ? "Programme connected" : "Initialize research programme"} <Save size={14}/></button></div>
      {programmeId && <p className="outbreak-record-id">Research programme: <b>{programmeName}</b> · Programme ID: <code>{programmeId}</code><br/>Investigation ID: <code>{investigationId}</code></p>}
    </section>

    <section className="outbreak-section">
      <div className="outbreak-section-heading"><div><small>02 / BIOLOGICAL INTELLIGENCE</small><h2>Validate synthetic biological inputs</h2></div><Dna size={20}/></div>
      <div className="outbreak-engine-grid">
        <article className="outbreak-engine-card">
          <div className="outbreak-engine-title"><div><Dna size={17}/><b>Nucleotide sequence validator</b></div><span className="engine-label">DEPLOYED APP ENGINE</span></div>
          <p>Runs the existing IUPAC alphabet, single-record FASTA and sequence-composition checks.</p>
          <label>SIMULATED genome fragment<textarea value={nucleotide} onChange={e=>{setNucleotide(e.target.value);setNucleotideResult(null);}} spellCheck={false}/></label>
          <button className="outbreak-primary" onClick={()=>void validateSequence("nucleotide")} disabled={sequenceBusy}>{sequenceBusy ? "Validating…" : "Run nucleotide validator"} <ArrowRight size={14}/></button>
          {nucleotideResult && <div className="outbreak-engine-result"><b><CheckCircle2 size={14}/> Actual validator response</b><div className="outbreak-result-metrics"><span><small>Length</small><strong>{nucleotideResult.length}</strong></span><span><small>GC content</small><strong>{nucleotideResult.gcPercent ?? "—"}%</strong></span><span><small>Ambiguous symbols</small><strong>{nucleotideResult.ambiguousSymbols ?? 0}</strong></span></div><small>SHA-256</small><code>{nucleotideResult.sha256}</code><p>{nucleotideResult.validation}</p></div>}
        </article>
        <article className="outbreak-engine-card">
          <div className="outbreak-engine-title"><div><Dna size={17}/><b>Protein sequence validator</b></div><span className="engine-label">DEPLOYED APP ENGINE</span></div>
          <p>Runs the existing amino-acid alphabet and FASTA-format checks. It does not identify the organism or validate antigen function.</p>
          <label>SIMULATED antigen sequence<textarea value={protein} onChange={e=>{setProtein(e.target.value);setProteinResult(null);setProteinRecordId("");}} spellCheck={false}/></label>
          <button className="outbreak-primary" onClick={()=>void validateSequence("protein")} disabled={sequenceBusy}>{sequenceBusy ? "Validating…" : "Run protein validator"} <ArrowRight size={14}/></button>
          {proteinResult && <div className="outbreak-engine-result"><b><CheckCircle2 size={14}/> Actual validator response</b><div className="outbreak-result-metrics"><span><small>Residues</small><strong>{proteinResult.length}</strong></span><span><small>Ambiguous X</small><strong>{proteinResult.ambiguousResidues ?? 0}</strong></span></div><small>SHA-256</small><code>{proteinResult.sha256}</code><p>{proteinResult.validation}</p><button onClick={()=>void saveProteinRecord()} disabled={sequenceBusy || !!proteinRecordId || !programmeId || !investigationId}>{proteinRecordId ? "Sequence saved" : "Save synthetic sequence for IEDB"} <Save size={13}/></button></div>}
          {proteinRecordId && <p className="outbreak-record-id">Biological record ID: <code>{proteinRecordId}</code></p>}
        </article>
      </div>
    </section>

    <section className="outbreak-section">
      <div className="outbreak-section-heading"><div><small>03 / IMMUNOINFORMATICS</small><h2>Run a live external MHC prediction</h2></div><Microscope size={20}/></div>
      <div className="outbreak-engine-card outbreak-iedb-card">
        <div className="outbreak-engine-title"><div><Sparkles size={17}/><b>IEDB Next-Generation Tools integration</b></div><span className="engine-label external">EXTERNAL ENGINE</span></div>
        <p>This submits the saved synthetic protein sequence to the IEDB API. It is a real external computation on artificial input, not evidence about a real pathogen or population.</p>
        <div className="outbreak-form-grid">
          <label>Analysis<select value={iedbClass} onChange={e=>setIedbClass(e.target.value as "mhc_i_binding"|"mhc_ii_binding")}><option value="mhc_i_binding">MHC class I · NetMHCpan EL</option><option value="mhc_ii_binding">MHC class II · NetMHCIIpan EL</option></select></label>
          <label>HLA allele(s)<input value={alleles} onChange={e=>setAlleles(e.target.value)} placeholder="HLA-A*02:01"/></label>
          <label>Peptide length minimum<input type="number" min="8" max="25" value={peptideMin} onChange={e=>setPeptideMin(e.target.value)}/></label>
          <label>Peptide length maximum<input type="number" min="8" max="25" value={peptideMax} onChange={e=>setPeptideMax(e.target.value)}/></label>
        </div>
        <div className="outbreak-button-row"><button className="outbreak-primary" onClick={()=>void runIedb()} disabled={iedbBusy || !proteinRecordId || !programmeId || !investigationId}>{iedbBusy ? "Submitting…" : "Submit to IEDB"} <ArrowRight size={14}/></button><button onClick={()=>void retrieveIedb()} disabled={iedbBusy || !iedbJob}><RefreshCw size={14}/> {iedbBusy ? "Checking…" : iedbPolling ? "Auto-checking · Check now" : "Retrieve result"}</button><button onClick={()=>void saveIedbResult()} disabled={iedbBusy || !iedbJob || iedbStatus !== "done" || peptideTables.length === 0 || iedbSaved}><Save size={14}/> {iedbSaved ? "Saved to register" : "Save reviewed result"}</button></div>
        {iedbJob && <div className="outbreak-engine-result"><b>External job provenance</b><div className="outbreak-result-metrics"><span><small>Status</small><strong>{iedbStatus || "submitted"}</strong></span><span><small>Tool</small><strong>{iedbJob.toolName}</strong></span></div><p>Pipeline: <code>{iedbJob.pipelineId || "not returned"}</code></p><p>Result ID: <code>{iedbJob.resultId}</code></p><p>Input SHA-256: <code>{iedbJob.inputSequenceSha256}</code></p><p className="outbreak-iedb-poll-status">{iedbStatus === "done" ? "Prediction complete." : iedbStatus === "error" || iedbStatus === "failed" ? "Prediction failed. Review the technical response." : iedbPollTimedOut ? "Automatic polling paused after 30 minutes. Retrieve result to resume." : "Status is checked automatically every 5 seconds for up to 30 minutes."}</p>{Boolean(iedbPayload) && <div className="outbreak-iedb-results">
            <div className="outbreak-iedb-results-heading"><b>IEDB job output</b><span>{iedbStatus.toUpperCase()} · {peptideRowCount} predicted peptide rows</span></div>
            {iedbStatus === "pending" && <div className="outbreak-iedb-status pending" role="status"><b>Prediction is still processing at IEDB.</b><span>The table below, if present, confirms the submitted sequence only. Select “Retrieve result” again after the external job advances to DONE. Peptide-level predictions are not available yet.</span></div>}
            {iedbStatus === "done" && peptideTables.length === 0 && <div className="outbreak-iedb-status warning" role="status"><b>IEDB reports the job as complete, but no peptide prediction table was returned.</b><span>We will not treat the input sequence or supporting metadata as predicted epitopes. Review the technical response below to diagnose the result.</span></div>}
            {peptideTables.length > 0 && <section className="outbreak-iedb-predictions">
              <div className="outbreak-iedb-section-heading"><b>Predicted peptide fragments</b><span>Actual IEDB output · {peptideRowCount} peptide–allele rows</span></div>
              <p>Each row represents a peptide prediction for an allele. The returned columns identify peptide sequence, position, HLA allele, EL score and percentile rank where supplied by IEDB. Lower percentile ranks generally indicate stronger predicted binding; EL scores are model scores, not probabilities.</p>
              {peptideTables.map((table, tableIndex) => {
                const peptideIndex = findIedbColumn(table.columns, "peptide", iedbJob?.toolName);
                const positionIndex = findIedbColumn(table.columns, "position", iedbJob?.toolName);
                const alleleIndex = findIedbColumn(table.columns, "allele", iedbJob?.toolName);
                const rankIndex = findIedbColumn(table.columns, "rank", iedbJob?.toolName);
                const scoreIndex = findIedbColumn(table.columns, "score", iedbJob?.toolName);
                const affinityIndex = findIedbColumn(table.columns, "affinity", iedbJob?.toolName);
                const rankedRows = table.rows.map((row, index) => ({
                  row, index,
                  rank: rankIndex >= 0 ? Number(String(row[rankIndex] ?? "").replace("%", "").trim()) : Number.NaN
                }));
                if (rankIndex >= 0) rankedRows.sort((a, b) =>
                  (Number.isFinite(a.rank) ? a.rank : Number.POSITIVE_INFINITY) -
                  (Number.isFinite(b.rank) ? b.rank : Number.POSITIVE_INFINITY) || a.index - b.index
                );
                const shortlist = rankedRows.slice(0, 10);
                const compactColumns = [
                  { label: "Peptide", index: peptideIndex },
                  { label: "Position", index: positionIndex },
                  { label: "HLA allele", index: alleleIndex },
                  { label: "Percentile rank", index: rankIndex },
                  { label: "Prediction score", index: scoreIndex },
                  { label: "Binding affinity", index: affinityIndex }
                ].filter(column => column.index >= 0);
                return <section className="outbreak-iedb-table-card" key={table.type + "-" + tableIndex}>
                  <div className="outbreak-iedb-table-heading"><b>{rankIndex >= 0 ? "Top predicted binders" : "Peptide predictions"}</b><span>{rankIndex >= 0 ? "Top 10 · lowest percentile rank first" : "First 10 rows · no percentile-rank field found"} · {table.rows.length.toLocaleString()} total rows</span></div>
                  <p>{rankIndex >= 0 ? "Prioritised by IEDB percentile rank only. Lower values indicate stronger predicted binding within the selected predictor; this is not a measure of immunogenicity." : "IEDB did not return a recognised percentile-rank field, so candidates are not automatically ranked. These rows are shown in their original order."}</p>
                  <div className="outbreak-iedb-table-scroll"><table>
                    <thead><tr><th>Display order</th>{compactColumns.map(column => <th key={column.label}>{column.label}</th>)}</tr></thead>
                    <tbody>{shortlist.map((item, displayIndex) => <tr key={item.index}><td>{rankIndex >= 0 ? displayIndex + 1 : item.index + 1}</td>{compactColumns.map(column => <td key={column.label}>{item.row[column.index] === null || item.row[column.index] === undefined || item.row[column.index] === "" ? "—" : String(item.row[column.index])}</td>)}</tr>)}</tbody>
                  </table></div>
                  <details><summary>View complete peptide dataset · {table.rows.length.toLocaleString()} rows · {table.columns.filter(column => !column.hidden).length} source columns</summary>
                    <div className="outbreak-iedb-table-scroll"><table>
                      <thead><tr>{table.columns.map((column, index) => ({ ...column, index })).filter(column => !column.hidden).map(column => <th key={column.name || column.index} title={column.description}>{column.displayName}</th>)}</tr></thead>
                      <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>{table.columns.map((column, index) => ({ ...column, index })).filter(column => !column.hidden).map(column => <td key={column.name || column.index}>{row[column.index] === null || row[column.index] === undefined || row[column.index] === "" ? "—" : String(row[column.index])}</td>)}</tr>)}</tbody>
                    </table></div>
                  </details>
                </section>;
              })}
            </section>}
            {inputTables.length > 0 && <section className="outbreak-iedb-supporting">
              <div className="outbreak-iedb-section-heading"><b>Submitted input sequence</b><span>Input confirmation, not a prediction</span></div>
              {inputTables.map((table, tableIndex) => {
                const visibleColumns = table.columns.map((column, index) => ({ ...column, index })).filter(column => !column.hidden);
                return <section className="outbreak-iedb-table-card" key={table.type + "-" + tableIndex}>
                  <div className="outbreak-iedb-table-heading"><b>Input sequence table</b><span>{table.rows.length} rows · {visibleColumns.length} columns</span></div>
                  <div className="outbreak-iedb-table-scroll"><table>
                    <thead><tr>{visibleColumns.map(column => <th key={column.name || column.index} title={column.description}>{column.displayName}</th>)}</tr></thead>
                    <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>{visibleColumns.map(column => <td key={column.name || column.index}>{row[column.index] === null || row[column.index] === undefined || row[column.index] === "" ? "—" : String(row[column.index])}</td>)}</tr>)}</tbody>
                  </table></div>
                </section>;
              })}
            </section>}
            {supportingTables.length > 0 && <section className="outbreak-iedb-supporting">
              <div className="outbreak-iedb-section-heading"><b>Supporting IEDB tables</b><span>Additional metadata</span></div>
              {supportingTables.map((table, tableIndex) => {
                const visibleColumns = table.columns.map((column, index) => ({ ...column, index })).filter(column => !column.hidden);
                return <section className="outbreak-iedb-table-card" key={table.type + "-" + tableIndex}>
                  <div className="outbreak-iedb-table-heading"><b>{table.type.replaceAll("_", " ")}</b><span>{table.rows.length} rows · {visibleColumns.length} columns</span></div>
                  <div className="outbreak-iedb-table-scroll"><table>
                    <thead><tr>{visibleColumns.map(column => <th key={column.name || column.index} title={column.description}>{column.displayName}</th>)}</tr></thead>
                    <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>{visibleColumns.map(column => <td key={column.name || column.index}>{row[column.index] === null || row[column.index] === undefined || row[column.index] === "" ? "—" : String(row[column.index])}</td>)}</tr>)}</tbody>
                  </table></div>
                </section>;
              })}
            </section>}
            <details><summary>View raw IEDB response (technical)</summary><pre>{JSON.stringify(iedbPayload, null, 2)}</pre></details>
          </div>}</div>}
        <div className="outbreak-caution"><CircleAlert size={15}/> IEDB stores submitted inputs and results under its own service terms. Use only synthetic or institutionally authorised sequences. A predicted binding result is not proof of immunogenicity, protection or clinical efficacy.</div>
      </div>
    </section>

    <section className="outbreak-section">
      <div className="outbreak-section-heading"><div><small>04 / THERAPEUTIC DISCOVERY</small><h2>Verify the deployed cheminformatics engine</h2></div><Beaker size={20}/></div>
      <div className="outbreak-engine-card">
        <div className="outbreak-engine-title"><div><FlaskConical size={17}/><b>RDKit molecular standardisation</b></div><span className="engine-label external">DEPLOYED PYTHON SERVICE</span></div>
        <p>Runs the existing authenticated molecular informatics service. The default ethanol structure is an engine reference input only, not a proposed antiviral or countermeasure.</p>
        <label>Reference SMILES<input value={chemistrySmiles} onChange={e=>{setChemistrySmiles(e.target.value);setChemistryResult(null);setChemistrySaved(false);}} spellCheck={false}/></label>
        <div className="outbreak-button-row"><button className="outbreak-primary" onClick={()=>void runChemistry()} disabled={molecularBusy || !chemistrySmiles.trim()}>{molecularBusy ? "Running RDKit…" : "Run RDKit analysis"} <ArrowRight size={14}/></button><button onClick={()=>void saveChemistry()} disabled={molecularBusy || !chemistryResult || chemistrySaved}><Save size={14}/> {chemistrySaved ? "Saved to workspace" : "Save analysis"}</button></div>
        {chemistryResult && <div className="outbreak-engine-result"><b><CheckCircle2 size={14}/> Actual RDKit service response</b><div className="outbreak-result-metrics"><span><small>Formula</small><strong>{chemistryResult.formula}</strong></span><span><small>RDKit</small><strong>{chemistryResult.standardisation.rdkit_version}</strong></span><span><small>Service</small><strong>{chemistryResult.service_version}</strong></span></div><div className="outbreak-descriptor-grid">{Object.entries(chemistryResult.descriptors).map(([key,value])=><span key={key}><small>{key.replaceAll("_"," ")}</small><b>{value}</b></span>)}</div><p>Pipeline: {chemistryResult.standardisation.standardisation_pipeline}</p><p>Input SHA-256: <code>{chemistryResult.input_sha256}</code></p><p>{chemistryResult.standardisation.warning}</p></div>}
      </div>
    </section>

    <section className="outbreak-section">
      <div className="outbreak-section-heading"><div><small>05 / CONNECTED RESEARCH TRACKS</small><h2>Move evidence into the right workspaces</h2></div><ClipboardList size={20}/></div>
      <div className="outbreak-track-grid">
        <article><span className="track-index">A</span><h3>Vaccine research</h3><p>Register antigen hypotheses, linked sequence records, construct rationale and source evidence. No vaccine-design or immunogenicity engine is claimed.</p><Link href="/vaccine-research">Open vaccine research <ArrowRight size={13}/></Link></article>
        <article><span className="track-index">B</span><h3>Immunoinformatics</h3><p>Run IEDB MHC class I/II predictions and preserve tool versions, parameters, sequence fingerprints and external run identifiers.</p><Link href="/immunoinformatics">Open immunoinformatics <ArrowRight size={13}/></Link></article>
        <article><span className="track-index">C</span><h3>Diagnostic research</h3><p>Record biomarker and assay hypotheses. Analytical and clinical performance remain separate fields; no diagnostic prediction engine is deployed.</p><Link href="/diagnostic-research">Open diagnostic research <ArrowRight size={13}/></Link></article>
        <article><span className="track-index">D</span><h3>Experimental validation</h3><p>Plan protocols, controls, replicates and assay records. This demonstration does not create laboratory observations or claim experimental validation.</p><Link href="/experiments">Open experiments & assays <ArrowRight size={13}/></Link></article>
      </div>
    </section>

    <section className="outbreak-section outbreak-close">
      <div><small>06 / SHARED GOVERNANCE AND REPORTING</small><h2>Trace the programme, not just the outputs.</h2><p>Use the persisted programme governance and portfolio report to review linked records, evidence provenance, audit history and stage-gate decisions.</p></div>
      <div className="outbreak-close-links"><Link href="/research-reporting"><Database size={15}/> Research portfolio reporting</Link><Link href="/research-governance"><ShieldCheck size={15}/> Research governance</Link><Link href="/evidence-relationships"><Activity size={15}/> Evidence relationships</Link></div>
    </section>
    <footer className="outbreak-footer">MARKOS BIO · PHASE 5 FLAGSHIP DEMONSTRATION · SYNTHETIC SCENARIO VERSION phase5-demo-v1</footer>
  </main>;
}
