"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FlaskConical, LoaderCircle, ShieldAlert } from "lucide-react";

type Target = { id: string; name: string; structure: string; proteinSequence: string };
type Compound = { id: string; name: string; smiles: string; inchikey: string; sourceReference: string };
type Prepared = {
  pdb_id?: string; chain?: string; receptor_pdbqt?: string; storage_path?: string; receptor_sha256?: string; center: number[]; size?: number[];
  compatibility?: { target_sequence_coverage_percent?: number; identity_percent?: number };
  provenance?: Record<string, unknown>; warnings?: string[];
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
  const [queueingBatchId, setQueueingBatchId] = useState("");
  const [batchActionMessages, setBatchActionMessages] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const groupedBatches = useMemo(() => {
    const groups = new Map<string, Batch[]>();
    for (const batch of batches) {
      const key = batch.target_id || batch.id;
      groups.set(key, [...(groups.get(key) || []), batch]);
    }
    return [...groups.entries()].map(([targetId, records]) => ({
      targetId,
      records: [...records].sort((a,b) => String(b.created_at || "").localeCompare(String(a.created_at || ""))),
    }));
  }, [batches]);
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

  // Long-running ligand preparation and Vina execution happen in the durable
  // worker queue, so refresh progress while any saved batch is still running.
  useEffect(() => {
    if (!batches.some(batch => batch.status === "running")) return;
    const timer = window.setInterval(() => { void refresh(); }, 8000);
    return () => window.clearInterval(timer);
  }, [batches, programmeId]);

  async function approveAndQueue(batch: Batch, targetName: string) {
    if (!["review_required","failed"].includes(batch.status)) return;
    const validCount = Number(batch.validated_ligands || 0);
    if (!validCount) { setBatchActionMessages(current => ({ ...current, [batch.id]: "No RDKit-validated compounds are available to prepare." })); return; }
    const approved = window.confirm(
      "Approve ligand preparation and AutoDock Vina screening for " + targetName + "?\\n\\n" +
      validCount + " validated compounds will be submitted as durable background jobs. The worker will prepare each ligand with RDKit/Meeko and create its Vina job only after a valid PDBQT is produced. This is an execution step, not just validation. Review the target structure, pocket and compound identities before approving."
    );
    if (!approved) return;
    setQueueingBatchId(batch.id);
    setBatchActionMessages(current => ({ ...current, [batch.id]: "Preparing ligands and submitting approved jobs…" }));
    try {
      const response = await fetch("/api/screening/batch/" + encodeURIComponent(batch.id) + "/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve_execution: true })
      });
      const payload = await readJson(response);
      if (!response.ok && response.status !== 202) throw new Error([payload.error, payload.detail].filter(Boolean).join(" — ") || "Could not prepare and queue this batch.");
      const message = (payload.preparation_jobs_queued || 0) + " durable ligand-preparation job(s) queued. Vina jobs will be created only after RDKit/Meeko preparation succeeds.";
      setBatchActionMessages(current => ({ ...current, [batch.id]: message }));
      await refresh();
    } catch (e) {
      setBatchActionMessages(current => ({ ...current, [batch.id]: e instanceof Error ? e.message : "Could not queue the approved batch." }));
    } finally {
      setQueueingBatchId("");
    }
  }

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
    const saved: Batch[] = [];
    let reusedCount = 0;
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
        if (payload.reused) reusedCount += 1;
        saved.push({ id: payload.batch_id, label: target.name + " · programme compound library", status: payload.status || "review_required", total_ligands: payload.submitted_count, validated_ligands: payload.valid_count, completed_ligands: 0, failed_ligands: payload.invalid_count + payload.duplicate_count, target_id: target.id });
      }
      await refresh();
      setBatches(current => {
        const ids = new Set(current.map(item => item.id));
        return [...saved.filter(item => !ids.has(item.id)), ...current];
      });
      if (saved.length) setNotice((saved.length - reusedCount) + " new persistent target-specific review batch(es) created" + (reusedCount ? "; " + reusedCount + " identical existing batch(es) safely reused" : "") + ". RDKit validated " + saved.reduce((sum,item)=>sum+item.validated_ligands,0) + " compound records across these results. No Vina jobs were queued and no docking was run.");
      if (failures.length) setError(failures.join(" "));
      if (!saved.length && !failures.length) setError("No review batches were created or reused.");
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
    {groupedBatches.length > 0 && <div className="dock-automation-results">{groupedBatches.map(group => {
      const latest = group.records[0];
      const targetName = targets.find(target => target.id === group.targetId)?.name || latest.label;
      const older = group.records.slice(1);
      return <article className="dock-history-item" key={group.targetId}>
        <div className="dock-history-summary"><span><b>{targetName} · programme compound library</b><small>{latest.validated_ligands}/{latest.total_ligands} validated · {latest.status} · {latest.completed_ligands} completed · {latest.failed_ligands} invalid/failed</small></span><span className="dock-history-score">{latest.status.replaceAll("_"," ")}</span></div>
        {latest.status === "running" && <p className="dock-prep-meta" role="status">Ligand preparation and/or AutoDock Vina execution is running in the background. This page refreshes progress automatically.</p>}
        {["review_required","failed"].includes(latest.status) && <div className="dock-actions">
          <span className="dock-muted">{latest.status === "failed" ? "A previous preparation attempt failed. Retry will submit only compounds without a linked Vina job; earlier attempts remain in history." : "RDKit validation is complete. No ligand preparation or docking has run yet. Review the target and pocket above before approving this target's batch."}</span>
          <button type="button" disabled={Boolean(queueingBatchId) || Number(latest.validated_ligands) < 1} onClick={() => void approveAndQueue(latest, targetName)}>
            {queueingBatchId === latest.id ? "Submitting background jobs…" : latest.status === "failed" ? "Retry failed ligand preparations" : "Approve & prepare ligands / queue Vina"}
          </button>
        </div>}
        {batchActionMessages[latest.id] && <p role="status" className="dock-prep-meta">{batchActionMessages[latest.id]}</p>}
        <p className="dock-muted">Current batch ID: <code>{latest.id}</code></p>
        {older.length > 0 && <details className="dock-optional-notes"><summary>{older.length} earlier batch attempt(s) retained in history</summary>{older.map(batch => <p key={batch.id}><code>{batch.id}</code> · {batch.status} · {batch.validated_ligands}/{batch.total_ligands} validated{batch.created_at ? " · " + new Date(batch.created_at).toLocaleString() : ""}</p>)}</details>}
      </article>;
    })}</div>}
    <p className="dock-muted">Whole-target automation requires at least 80% of the registered protein sequence to be represented. Lower-coverage structures remain available for a separately defined domain investigation, not silently treated as full-target receptors. A sequence match, chemical similarity or Vina score does not establish disease-specific activity or binding. Every batch remains in review-required status until a researcher explicitly approves ligand preparation and execution.</p>
  </section>;
}
