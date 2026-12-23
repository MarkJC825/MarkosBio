"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FlaskConical, LoaderCircle, ShieldAlert } from "lucide-react";

type Target = { id: string; name: string; structure: string; proteinSequence: string };
type Compound = { id: string; name: string; smiles: string; inchikey: string; sourceReference: string };
type Prepared = {
  pdb_id?: string; chain?: string; receptor_pdbqt?: string; storage_path?: string; receptor_sha256?: string; center: number[]; size?: number[];
  compatibility?: { target_sequence_coverage_percent?: number; identity_percent?: number };
  provenance?: Record<string, unknown>; receptor_sha256?: string; warnings?: string[];
};
type Batch = { id: string; label: string; status: string; total_ligands: number; validated_ligands: number; completed_ligands: number; failed_ligands: number; target_id: string; created_at?: string };
type Props = { programmeId: string; targets: Target[]; compounds: Compound[]; preparedTargets: Record<string, Prepared> };
const csvCell = (value: unknown) => '"' + String(value ?? "").replaceAll('"', '""') + '"';

async function readJson(response: Response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("The server returned an unreadable response (HTTP " + response.status + ")."); }
}

export function ProgrammeScreeningPreparation({ programmeId, targets, compounds, preparedTargets }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(false);
  const [excluded, setExcluded] = useState<Array<{name:string;reason:string}>>([]);

  const usableCompounds = useMemo(() => compounds.filter(item => item.smiles.trim()), [compounds]);
  const missingSmiles = compounds.length - usableCompounds.length;
  const eligibleTargets = useMemo(() => targets.flatMap(target => {
    const prepared = preparedTargets[target.id];
    const coverage = Number(prepared?.compatibility?.target_sequence_coverage_percent ?? 0);
    const centreValid = Array.isArray(prepared?.center) && prepared.center.length === 3 && prepared.center.every(Number.isFinite);
    if (!prepared?.storage_path || !/^[a-f0-9]{64}$/i.test(prepared.receptor_sha256 || "") || !centreValid || coverage < 80) return [];
    return [{ target, prepared, coverage }];
  }), [targets, preparedTargets]);

  async function refresh() {
    if (!programmeId) { setBatches([]); return; }
    setLoading(true);
    try {
      const response = await fetch("/api/screening/batch?programme_id=" + encodeURIComponent(programmeId), { cache: "no-store" });
      const payload = await readJson(response);
      if (!response.ok) throw new Error(payload.error || "Could not load saved screening preparation batches.");
      setBatches(Array.isArray(payload.batches) ? payload.batches : []);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load saved screening batches."); }
    finally { setLoading(false); }
  }

  useEffect(() => { void refresh(); }, [programmeId]);

  async function createReviewBatches() {
    if (!programmeId) { setError("Select an active research programme first."); return; }
    if (!usableCompounds.length) { setError("No programme compounds have usable saved SMILES. Resolve molecular structures in the Compound Registry first."); return; }
    if (!eligibleTargets.length) { setError("No target has a prepared receptor with at least 80% full-sequence coverage and a valid suggested pocket centre. Complete target preparation and review partial structures first."); return; }
    setBusy(true); setError(""); setNotice(""); setExcluded([]);
    const skipped = targets.filter(target => !eligibleTargets.some(item => item.target.id === target.id)).map(target => {
      const prepared = preparedTargets[target.id];
      const coverage = Number(prepared?.compatibility?.target_sequence_coverage_percent ?? 0);
      return { name: target.name, reason: !prepared?.storage_path ? "No persisted, integrity-checked receptor artifact is available. Run Find structures & prepare all targets." : coverage < 80 ? "Only " + coverage.toFixed(2) + "% of the registered full sequence is represented; domain-specific review is required before whole-target screening." : "The persisted receptor manifest or pocket coordinates are incomplete." };
    });
    setExcluded(skipped);
    const created: Batch[] = [];
    const failures: string[] = [];
    try {
      for (const item of eligibleTargets) {
        const { target } = item;
        const header = ["name","smiles","compound_id","source_reference","inchi_key"];
        const rows = usableCompounds.map(compound => [compound.name, compound.smiles, compound.id, compound.sourceReference, compound.inchikey]);
        const csv = [header.join(","), ...rows.map(row => row.map(csvCell).join(","))].join("\r\n");
        const form = new FormData();
        form.set("file", new File([csv], "programme-compounds-" + target.id + ".csv", { type: "text/csv" }));
        form.set("target_id", target.id);
        form.set("programme_id", programmeId);
        form.set("automated_programme_preparation", "true");
        const response = await fetch("/api/screening/batch", { method: "POST", body: form });
        const payload = await readJson(response);
        if (!response.ok) { failures.push(target.name + ": " + (payload.error || "Batch validation failed.")); continue; }
        created.push({ id: payload.batch_id, label: target.name + " · programme compound library", status: "review_required", total_ligands: payload.submitted_count, validated_ligands: payload.valid_count, completed_ligands: 0, failed_ligands: payload.invalid_count + payload.duplicate_count, target_id: target.id });
      }
      await refresh();
      setBatches(current => {
        const ids = new Set(current.map(item => item.id));
        return [...created.filter(item => !ids.has(item.id)), ...current];
      });
      if (created.length) setNotice("Created " + created.length + " persistent target-specific review batch(es). RDKit validated " + created.reduce((sum,item)=>sum+item.validated_ligands,0) + " compound records. No Vina jobs were queued and no docking was run.");
      if (failures.length) setError(failures.join(" "));
      if (!created.length && !failures.length) setError("No review batches were created.");
    } catch (e) { setError(e instanceof Error ? e.message : "Programme screening preparation failed."); }
    finally { setBusy(false); }
  }

  return <section className="dock-panel" aria-labelledby="programme-screening-preparation-title">
    <div className="dock-heading"><FlaskConical size={17}/><div>
      <h2 id="programme-screening-preparation-title">Automated programme screening preparation</h2>
      <p>Build one persistent, RDKit-validated review batch per eligible prepared target. The server retrieves the target's saved receptor artifact, verifies its SHA-256 checksum and uses the saved pocket coordinates. No receptor files are passed from browser memory and no docking is run.</p>
    </div></div>
    <div className="dock-actions"><span>{usableCompounds.length} compounds have saved SMILES; {missingSmiles} lack a usable SMILES. {eligibleTargets.length} target receptor(s) currently meet the automatic whole-target preparation threshold.</span>
      <button type="button" disabled={busy || loading || !programmeId || !eligibleTargets.length || !usableCompounds.length} onClick={() => void createReviewBatches()}>
        {busy ? "Building target review batches…" : "Prepare programme screening sets"}
      </button>
    </div>
    {loading && <p className="dock-prep-meta">Loading saved screening batches…</p>}
    {notice && <p role="status" className="dock-prep-meta"><CheckCircle2 size={14} className="inline"/> {notice}</p>}
    {error && <p role="alert" className="dock-error"><ShieldAlert size={14} className="inline"/> {error}</p>}
    {excluded.length > 0 && <details className="dock-optional-notes"><summary>Targets held for scientific review ({excluded.length})</summary>{excluded.map(item=><p key={item.name}><b>{item.name}:</b> {item.reason}</p>)}</details>}
    {batches.length > 0 && <div className="dock-automation-results">{batches.map(batch=><article className="dock-history-item" key={batch.id}>
      <div className="dock-history-summary"><span><b>{batch.label}</b><small>{batch.validated_ligands}/{batch.total_ligands} validated · {batch.status} · {batch.completed_ligands} completed · {batch.failed_ligands} invalid/failed</small></span><span className="dock-history-score">{batch.status.replaceAll("_"," ")}</span></div>
      <p className="dock-muted">Saved batch ID: <code>{batch.id}</code></p>
    </article>)}</div>}
    <p className="dock-muted">Whole-target automation requires at least 80% of the registered protein sequence to be represented. Lower-coverage structures remain available for a separately defined domain investigation, not silently treated as full-target receptors. A sequence match, chemical similarity or Vina score does not establish disease-specific activity or binding. Every batch remains in review-required status until a researcher explicitly approves ligand preparation and execution.</p>
  </section>;
}
