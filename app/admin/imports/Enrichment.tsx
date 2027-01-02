"use client";

import { useState } from "react";
import type { Applied } from "@/lib/enrich/apply";
import { useSave } from "../_ui/SaveForm";

/** Adds the developer details and pictures waiting on the server. */
export function Enrichment() {
  const { save, busy, said } = useSave();
  const [result, setResult] = useState<(Applied & { dryRun: boolean }) | null>(null);

  async function run(dryRun: boolean) {
    setResult(null);
    const data = await save<Applied>("/api/admin/enrichment", "POST", { dryRun }, dryRun ? "Checked. Nothing was changed." : "Applied.");
    if (data) setResult({ ...data, dryRun });
  }

  return (
    <section>
      <h2>Apply enrichment</h2>
      <p>Adds developer details and pictures from the enrichment folder on the server. It only fills blanks, and never changes what staff entered.</p>
      <div className="admin-actions">
        <button type="button" className="btn btn-small btn-quiet" disabled={busy} onClick={() => void run(true)}>Dry run</button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => { if (window.confirm("Add these details and pictures to the projects?")) void run(false); }}>
          {busy ? "Working…" : "Apply"}
        </button>
        {said}
      </div>
      {result && (
        <>
          <p>
            Files: {result.bundles}. {result.dryRun ? "Would change" : "Changed"}: {result.applied}. Unchanged: {result.unchanged}.{" "}
            Skipped: {result.skipped.length}. Pictures {result.dryRun ? "to add" : "added"}: {result.images}.
          </p>
          {result.skipped.length > 0 && <ul className="small">{result.skipped.map((s) => <li key={s.file}>{s.file}: {s.why}</li>)}</ul>}
        </>
      )}
    </section>
  );
}
