"use client";

import { useState, type FormEvent } from "react";
import { LABELS } from "@/lib/admin/labels";
import type { Preview } from "@/lib/admin/spreadsheet";
import { Changes } from "./Changes";
import { useSave } from "./SaveForm";

const ACTION = { create: "Add", change: "Change", same: "No change", error: "Error" };

/** Upload, look at what would change, then confirm. */
export function SheetForm() {
  const { save, busy, said } = useSave();
  const [preview, setPreview] = useState<Preview | null>(null);

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setPreview(null);
    setPreview(await save<Preview>("/api/admin/spreadsheet", "POST", new FormData(form), "Nothing has been saved yet. Check the rows below."));
  }
  async function apply() {
    const r = await save<{ created: number; changed: number }>(`/api/admin/spreadsheet/${preview!.id}`, "POST", {}, "Applied. The catalogue is up to date.");
    if (r) setPreview(null);
  }
  const count = (a: keyof typeof ACTION) => preview?.rows.filter((r) => r.action === a).length ?? 0;
  const moves = count("create") + count("change");

  return (
    <>
      <form onSubmit={upload}>
        <div className="admin-grid">
          <label className="field">CSV or .xlsx file<input type="file" name="file" accept=".csv,.xlsx" required onChange={() => setPreview(null)} /></label>
        </div>
        <div className="admin-actions"><button className="btn btn-small" disabled={busy}>{busy ? "Working…" : "Preview"}</button>{said}</div>
      </form>
      {preview && (
        <section aria-label="Preview">
          <h2>Preview of {preview.file}</h2>
          <p>{count("create")} to add, {count("change")} to change, {count("same")} with no change, {preview.errors} with errors.</p>
          <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
            <table className="admin-table">
              <thead><tr><th scope="col">Row</th><th scope="col">Project</th><th scope="col">Result</th><th scope="col">What would change</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={r.action === "error" ? "is-bad" : undefined}>
                    <td>{r.line}</td>
                    <td>{r.name ?? r.slug ?? ""}{r.name && r.slug && <div className="small muted">{r.slug}</div>}</td>
                    <td>{ACTION[r.action]}</td>
                    <td>{r.errors.length ? <ul>{r.errors.map((e) => <li key={e}>{e}</li>)}</ul> : <Changes list={r.changes} labels={LABELS} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.errors > 0 ? <p className="error">Correct the rows with errors and upload the file again. A spreadsheet is applied whole or not at all.</p>
            : moves > 0 ? <button type="button" className="btn" disabled={busy} onClick={apply}>Apply {moves} {moves === 1 ? "row" : "rows"}</button>
            : <p>There is nothing to apply.</p>}
        </section>
      )}
    </>
  );
}
