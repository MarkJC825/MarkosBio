"use client";

import { useState } from "react";
import { Trash2, X } from "lucide-react";

type DeleteResult = { ok: boolean; message?: string };
export function RecordDeleteButton({ recordName, onDelete, onDeleted, onError, disabled = false, confirmMessage }: {
  recordName: string;
  onDelete: () => Promise<DeleteResult>;
  onDeleted?: (result: DeleteResult) => void;
  confirmMessage?: string;
  onError?: (message: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  async function confirmDelete() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await onDelete();
      if (!result.ok) {
        onError?.(result.message ?? "This record could not be deleted.");
        return;
      }
      setOpen(false);
      onDeleted?.(result);
    } catch {
      onError?.("Deletion could not be completed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button type="button" className="workspace-delete" disabled={disabled || busy} onClick={() => setOpen(true)} aria-label={"Delete " + recordName} title={"Delete " + recordName}><Trash2 size={15}/></button>
    {open && <div className="record-delete-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
      <section className="record-delete-modal" role="dialog" aria-modal="true" aria-labelledby="record-delete-title">
        <button type="button" className="record-delete-close" onClick={() => setOpen(false)} disabled={busy} aria-label="Close"><X size={16}/></button>
        <div className="record-delete-icon"><Trash2 size={19}/></div>
        <h2 id="record-delete-title">Delete {recordName}?</h2>
        <p>{confirmMessage ?? "This permanently deletes this research record and its linked data. This action cannot be undone."}</p>
        <div className="record-delete-actions">
          <button type="button" className="record-delete-cancel" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
          <button type="button" className="record-delete-confirm" onClick={() => void confirmDelete()} disabled={busy}>{busy ? "Deleting…" : "Delete permanently"}</button>
        </div>
      </section>
    </div>}
  </>;
}
