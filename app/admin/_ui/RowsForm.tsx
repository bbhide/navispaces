"use client";

import { useState } from "react";
import { useSave } from "./SaveForm";

export interface Column { key: string; label: string; hint?: string }
export interface RowValue { id?: number; locked?: boolean; [key: string]: string | number | boolean | null | undefined }

interface Props {
  url: string;
  columns: Column[];
  rows: RowValue[];
  add: string;
  label: string;
  /** In a locked row this column cannot be changed, and the row cannot be removed. */
  lockedKey?: string;
}

/** A short list edited in place and saved whole: flats, or registrations. */
export function RowsForm({ url, columns, rows, add, label, lockedKey }: Props) {
  const { save, busy, said } = useSave();
  const stored = JSON.stringify(rows);
  const [seen, setSeen] = useState(stored);
  const [list, setList] = useState(() => rows.map((r, i) => ({ at: i, r })));
  const [next, setNext] = useState(rows.length);
  // After a save the page sends the rows as stored, new ones now with their ids.
  if (seen !== stored) {
    setSeen(stored);
    setList(rows.map((r, i) => ({ at: next + i, r })));
    setNext(next + rows.length);
  }
  const set = (at: number, key: string, v: string) => setList(list.map((x) => (x.at === at ? { at, r: { ...x.r, [key]: v } } : x)));

  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      void save(url, "PUT", list.map(({ r }) => ({ ...(r.id && { id: r.id }), ...Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? ""])) })));
    }}>
      <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
        <table className="admin-table">
          <thead><tr>{columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}<th scope="col"><span className="sr">Remove</span></th></tr></thead>
          <tbody>
            {list.map(({ at, r }, n) => (
              <tr key={at}>
                {columns.map((c) => (
                  <td key={c.key}>
                    <input type="text" aria-label={`${c.label}, row ${n + 1}`} value={String(r[c.key] ?? "")} readOnly={r.locked && c.key === lockedKey}
                      placeholder={c.hint} onChange={(e) => set(at, c.key, e.target.value)} />
                  </td>
                ))}
                <td>{r.locked ? <span className="small muted">From MahaRERA</span>
                  : <button type="button" className="linkbtn" onClick={() => setList(list.filter((x) => x.at !== at))}>Remove<span className="sr"> row {n + 1}</span></button>}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={columns.length + 1} className="muted">None yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="admin-actions">
        <button type="button" className="btn btn-quiet btn-small" onClick={() => { setList([...list, { at: next, r: {} }]); setNext(next + 1); }}>{add}</button>
        <button className="btn btn-small" disabled={busy}>{busy ? "Saving…" : label}</button>
        {said}
      </div>
    </form>
  );
}
