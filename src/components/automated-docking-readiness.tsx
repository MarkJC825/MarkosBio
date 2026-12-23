"use client";
import { useState } from "react";

type Target = { id: string; name: string; structure: string; proteinSequence: string };
type Prepared = {
  status: string; pdb_id: string; chain: string; receptor_pdbqt: string;
  center: number[]; size: number[]; compatibility: { status: string; compatible: boolean; identity_percent: number; structure_coverage_percent: number; target_sequence_coverage_percent: number; message: string; substitutions?: Array<{ target_position: number; target_residue: string; structure_position: number; structure_residue: string }> };
  preparation_engine: string; atom_count: number; residue_count: number;
  pocket: Record<string, unknown>; warnings: string[];
  structure_metadata?: { resolution_angstrom: number | null; experimental_method: string | null; hetero_components: Array<{ residue_name: string; residue_number: string; atom_count: number; classification_hint: string }> };
};
type ResultRow = {
  target_id: string; target_name: string; status: string; message: string;
  review?: { coverage: number; resolution: number | null; method: string | null; pocketMethod: string; pocketCenter: number[] | null; hetero: Array<{ residue_name: string; residue_number: string; atom_count: number; classification_hint: string }>; warnings: string[]; atomCount: number; residueCount: number };
  candidates?: Array<{ pdb_id: string; chain: string; identity_percent: number; structure_coverage_percent: number; target_sequence_coverage_percent: number; coordinate_atom_count: number; coordinate_residue_count: number; resolution_angstrom: number | null; experimental_method: string | null; reference_ligand_count: number }> ;
  selected?: { pdb_id: string; chain: string; identity_percent: number; structure_coverage_percent: number; target_sequence_coverage_percent: number; coordinate_atom_count: number; coordinate_residue_count: number; resolution_angstrom: number | null; experimental_method: string | null; reference_ligand_count: number };
};
type Props = {
  programmeId: string;
  targets: Target[];
  selectedTargetId: string;
  onPrepared: (targetId: string, prepared: Prepared) => void;
  onTargetPrepared?: (targetId: string, prepared: Prepared) => void;
};
async function json(response: Response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("The server returned an unreadable response (HTTP " + response.status + ")."); }
}
export function AutomatedDockingReadiness({ programmeId, targets, selectedTargetId, onPrepared, onTargetPrepared }: Props) {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  async function run() {
    if (!programmeId) { setError("Select an active research programme first."); return; }
    if (!targets.length) { setError("This programme has no registered biological targets."); return; }
    setBusy(true); setError(""); setRows([]);
    try {
      setStage("Searching RCSB for sequence-compatible experimental structures…");
      const response = await fetch("/api/screening/resolve-target-structures", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ programmeId })
      });
      const payload = await json(response);
      if (!response.ok) throw new Error(payload.error || "Could not resolve programme target structures.");
      const next: ResultRow[] = payload.results || [];
      setRows(next);
      for (const row of next) {
        if (row.status !== "structure_resolved") continue;
        setStage("Preparing receptor and identifying a candidate pocket for " + row.target_name + "…");
        const preparedResponse = await fetch("/api/screening/prepare-target-receptor", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetId: row.target_id })
        });
        const preparedPayload = await json(preparedResponse);
        if (!preparedResponse.ok) {
          setRows(current => current.map(item => item.target_id === row.target_id
            ? { ...item, status: "preparation_failed", message: String(preparedPayload.error || preparedPayload.detail || "Receptor preparation failed.") }
            : item));
          continue;
        }
        const prepared = preparedPayload as Prepared;
        const coverage = Number(prepared.compatibility?.target_sequence_coverage_percent ?? row.selected?.target_sequence_coverage_percent ?? 0);
        const metadata = prepared.structure_metadata;
        const review = {
          coverage,
          resolution: metadata?.resolution_angstrom ?? row.selected?.resolution_angstrom ?? null,
          method: metadata?.experimental_method ?? row.selected?.experimental_method ?? null,
          pocketMethod: String(prepared.pocket?.method || "Pocket method not reported"),
          pocketCenter: Array.isArray(prepared.center) ? prepared.center : null,
          hetero: metadata?.hetero_components || [],
          warnings: prepared.warnings || [],
          atomCount: prepared.atom_count,
          residueCount: prepared.residue_count
        };
        setRows(current => current.map(item => item.target_id === row.target_id
          ? { ...item, status: "prepared_for_review", message: "Receptor prepared. Automated checks are complete; scientific review is still required.", review }
          : item));
        onTargetPrepared?.(row.target_id, prepared);
        if (row.target_id === selectedTargetId) onPrepared(row.target_id, prepared);
      }
      setStage("Structure resolution and receptor preparation finished. Review each target's evidence and warnings before docking.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Automated target preparation failed.");
    } finally { setBusy(false); }
  }
  return <section className="dock-panel" aria-labelledby="automated-readiness-title">
    <div className="dock-heading"><span aria-hidden="true">✦</span><div>
      <h2 id="automated-readiness-title">Automated programme target preparation</h2>
      <p>Search RCSB using each registered UniProt accession or protein sequence, verify exact chain compatibility, then prepare compatible receptors and persist their provenance. No docking is launched automatically.</p>
    </div></div>
    <div className="dock-actions">
      <span>{targets.length} registered target(s) in this programme. Existing validated target sequences are used; no target identities are hard-coded.</span>
      <button type="button" disabled={busy || !programmeId || !targets.length} onClick={() => void run()}>
        {busy ? "Preparing programme targets…" : "Find structures & prepare all targets"}
      </button>
    </div>
    {stage && <p className="dock-prep-meta" role="status">{stage}</p>}
    {error && <p className="dock-error" role="alert">{error}</p>}
    {rows.length > 0 && <div className="dock-automation-results">
      {rows.map(row => <article key={row.target_id} className="dock-history-item">
        <div className="dock-history-summary">
          <span><b>{row.target_name}</b><small>{row.message}</small></span>
          <span className="dock-history-score">{row.status.replaceAll("_", " ")}</span>
        </div>
        {row.candidates && row.candidates.length > 1 && <details className="dock-history-detail">
          <summary>Compare {row.candidates.length} compatible structure candidates</summary>
          <ol>{row.candidates.map((candidate, index) => <li key={candidate.pdb_id + candidate.chain}>
            <b>{candidate.pdb_id}, chain {candidate.chain}</b>: {candidate.target_sequence_coverage_percent}% target coverage; {candidate.coordinate_residue_count} resolved residues; {candidate.reference_ligand_count} ligand-like components; {candidate.resolution_angstrom == null ? "resolution unreported" : candidate.resolution_angstrom + " Å"}.
            {index === 0 ? " Selected candidate." : ""}
          </li>)}</ol>
        </details>}
        {row.selected && <div className="dock-history-detail">
          <p>RCSB PDB {row.selected.pdb_id} · chain {row.selected.chain} · {row.selected.identity_percent}% identity · {row.selected.structure_coverage_percent}% chain coverage · {row.selected.target_sequence_coverage_percent}% of full target represented</p>
          <p>Resolved coordinates: {row.selected.coordinate_atom_count} atoms across {row.selected.coordinate_residue_count} residues · Method: {row.selected.experimental_method || "Not reported"} · Resolution: {row.selected.resolution_angstrom == null ? "Not reported" : row.selected.resolution_angstrom + " Å"} · Reference ligand-like residues: {row.selected.reference_ligand_count}</p>
        </div>}
        {row.review && <div className="dock-history-detail" aria-label="Automated docking readiness review">
          <p><b>Automated docking-readiness review · scientific sign-off required</b></p>
          <p>Target coverage: {row.review.coverage.toFixed(2)}% ({row.review.coverage >= 80 ? "near-full construct" : row.review.coverage >= 30 ? "partial domain/construct" : "short fragment; high caution"}). Receptor coordinates: {row.review.atomCount} atoms across {row.review.residueCount} residues.</p>
          <p>Experimental evidence: {row.review.method || "method not reported"} · {row.review.resolution == null ? "resolution not reported" : row.review.resolution + " Å resolution"}.</p>
          <p>Binding-site evidence: {row.review.pocketMethod}. {row.review.pocketCenter ? "Suggested grid centre: " + row.review.pocketCenter.map(value => value.toFixed(2)).join(", ") + " Å." : "No grid centre was returned."}</p>
          <p>Non-solvent bound components/cofactor candidates: {row.review.hetero.length ? row.review.hetero.map(item => item.residue_name + " (" + item.atom_count + " atoms)").join(", ") : "None detected on the selected chain; absence does not prove the target is cofactor-independent."}</p>
          {row.review.warnings.length > 0 && <ul>{row.review.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
        </div>}
      </article>)}
    </div>}
    <p className="dock-muted">Automated review reports construct coverage, experimental method/resolution, pocket provenance and non-solvent bound components. These checks support triage, not scientific validation. Review the binding site, missing residues, cofactors and grid before docking; unsuitable targets remain blocked and no structure is invented.</p>
  </section>;
}
