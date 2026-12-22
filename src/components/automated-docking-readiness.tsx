"use client";
import { useState } from "react";

type Target = { id: string; name: string; structure: string; proteinSequence: string };
type Prepared = {
  status: string; pdb_id: string; chain: string; receptor_pdbqt: string;
  center: number[]; size: number[]; compatibility: { status: string; compatible: boolean; identity_percent: number; structure_coverage_percent: number; target_sequence_coverage_percent: number; message: string; substitutions?: Array<{ target_position: number; target_residue: string; structure_position: number; structure_residue: string }> };
  preparation_engine: string; atom_count: number; residue_count: number;
  pocket: Record<string, unknown>; warnings: string[];
};
type ResultRow = {
  target_id: string; target_name: string; status: string; message: string;
  selected?: { pdb_id: string; chain: string; identity_percent: number; structure_coverage_percent: number; target_sequence_coverage_percent: number; coordinate_atom_count: number; coordinate_residue_count: number; resolution_angstrom: number | null; experimental_method: string | null; reference_ligand_count: number };
};
type Props = {
  programmeId: string;
  targets: Target[];
  selectedTargetId: string;
  onPrepared: (targetId: string, prepared: Prepared) => void;
};
async function json(response: Response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("The server returned an unreadable response (HTTP " + response.status + ")."); }
}
export function AutomatedDockingReadiness({ programmeId, targets, selectedTargetId, onPrepared }: Props) {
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
        setRows(current => current.map(item => item.target_id === row.target_id
          ? { ...item, status: "prepared_for_review", message: "Sequence-compatible receptor prepared and saved. Review the proposed binding site before docking." }
          : item));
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
        {row.selected && <div className="dock-history-detail">
          <p>RCSB PDB {row.selected.pdb_id} · chain {row.selected.chain} · {row.selected.identity_percent}% identity · {row.selected.structure_coverage_percent}% chain coverage · {row.selected.target_sequence_coverage_percent}% of full target represented</p>
          <p>Resolved coordinates: {row.selected.coordinate_atom_count} atoms across {row.selected.coordinate_residue_count} residues · Method: {row.selected.experimental_method || "Not reported"} · Resolution: {row.selected.resolution_angstrom == null ? "Not reported" : row.selected.resolution_angstrom + " Å"} · Reference ligand-like residues: {row.selected.reference_ligand_count}</p>
        </div>}
      </article>)}
    </div>}
    <p className="dock-muted">A sequence match establishes construct correspondence, not target validity. Pocket selection, cofactors, missing residues and grid dimensions still require scientific review. Targets without suitable experimental structures remain blocked; the system will not invent or substitute structures.</p>
  </section>;
}
