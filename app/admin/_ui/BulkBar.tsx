"use client";

import { useState, type ReactNode } from "react";

interface Props {
  count: number;
  total: number;
  /** Every row on the page is chosen and there are more that match. */
  offerAll: boolean;
  onAll: () => void;
  onClear: () => void;
  /** Something is running: how far it has got. */
  progress: { done: number; of: number } | null;
  busy: boolean;
  children: ReactNode;
}
const n = (v: number) => v.toLocaleString("en-IN");

/** Stays at the foot of the screen while rows are chosen, so the actions are at hand however long the list is. */
export function BulkBar({ count, total, offerAll, onAll, onClear, progress, busy, children }: Props) {
  if (!count) return null;
  return (
    <div className="bulk" role="region" aria-label="Change the chosen projects">
      <p className="bulk-count">
        <b>{n(count)} chosen</b>
        {offerAll && !busy && <button type="button" className="linkbtn" onClick={onAll}>Choose all {n(total)} that match</button>}
        {!busy && <button type="button" className="linkbtn" onClick={onClear}>Clear</button>}
      </p>
      {progress
        ? <div className="bulk-progress" role="status"><progress value={progress.done} max={progress.of} aria-label="Progress" />{n(progress.done)} of {n(progress.of)} done. Keep this page open.</div>
        : <div className="bulk-actions">{children}</div>}
    </div>
  );
}

/** A bulk action that needs an answer first. Its button opens the boxes; the last button says what will happen. */
export function BulkChoice({ label, go, disabled, children, onGo }: { label: string; go: string; disabled: boolean; children: ReactNode; onGo: (data: FormData) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn btn-small btn-quiet" disabled={disabled} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form className="bulk-choice" onSubmit={(e) => { e.preventDefault(); setOpen(false); onGo(new FormData(e.currentTarget)); }}>
      {children}
      <button className="btn btn-small" disabled={disabled}>{go}</button>
      <button type="button" className="linkbtn" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}
