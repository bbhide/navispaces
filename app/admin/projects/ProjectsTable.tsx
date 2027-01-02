"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { BulkResult, Refused } from "@/lib/admin/bulk";
import { hrefWith, type Params } from "@/lib/admin/table";
import type { Tier } from "@/lib/types";
import { BulkBar, BulkChoice } from "../_ui/BulkBar";
import { DataTable, type TableColumn, type TableRow } from "../_ui/DataTable";
import { send } from "../_ui/send";
import { useToast } from "../_ui/Toasts";

const PATH = "/api/admin/projects/bulk";
/** Small enough that the count on screen keeps moving. The route takes 500. */
const AT_ONCE = 25;
const EXPORT_AT_ONCE = 500;

const many = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "project" : "projects"}`;
const parts = (list: string[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

type Change = { action: "publish" | "unpublish" | "checked" } | { action: "tier"; tier: Tier; reason: string } | { action: "area"; node: string };

interface Props {
  columns: TableColumn[];
  rows: TableRow[];
  total: number;
  params: Params;
  filters: Params;
  areas: { slug: string; name: string }[];
  empty: ReactNode;
}

/** The list of projects with tick boxes. What is chosen stays chosen from page to page, until the filters change. */
export function ProjectsTable({ columns, rows, total, params, filters, areas, empty }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [refused, setRefused] = useState<Refused[]>([]);
  const [error, setError] = useState("");
  const [tier, setTier] = useState<Tier>("full");

  const toggle = (id: string) => setPicked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const toggleAll = (on: boolean) => setPicked((old) => { const next = new Set(old); for (const r of rows) if (on) next.add(r.id); else next.delete(r.id); return next; });

  async function chooseAll() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(hrefWith(PATH, filters));
      if (!res.ok) throw new Error();
      setPicked(new Set(((await res.json()) as { slugs: string[] }).slugs));
    } catch {
      setError("The rest of the list could not be read. Try again.");
    }
    setBusy(false);
  }

  async function run(change: Change, did: string, ask?: string) {
    const list = [...picked];
    if (ask && !window.confirm(ask)) return;
    setBusy(true);
    setError("");
    setRefused([]);
    setProgress({ done: 0, of: list.length });
    const [no, left]: [Refused[], Set<string>] = [[], new Set(list)];
    for (const slugs of parts(list, AT_ONCE)) {
      const r = await send<BulkResult>(PATH, "POST", { ...change, slugs });
      if (!r.ok) {
        // The same answer would come back for the rest, so stop. What was not reached stays chosen.
        setError(r.error);
        break;
      }
      for (const s of r.data.done) left.delete(s);
      no.push(...r.data.refused);
      setProgress((p) => p && { ...p, done: p.done + slugs.length });
    }
    setRefused(no);
    setPicked(left);
    setProgress(null);
    setBusy(false);
    const done = list.length - left.size;
    if (done) toast(`${many(done)} ${did}.`);
    router.refresh();
  }

  async function exportCsv() {
    setBusy(true);
    setError("");
    try {
      const texts: string[] = [];
      for (const slugs of parts([...picked], EXPORT_AT_ONCE)) {
        const res = await fetch(PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "export", slugs }) });
        if (!res.ok) throw new Error();
        const text = await res.text(); // the mark for Excel at the start is dropped by text()
        texts.push(texts.length ? text.slice(text.indexOf("\r\n") + 2) : text);
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\uFEFF", ...texts], { type: "text/csv" }));
      a.download = `navispaces-projects-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast(`${many(picked.size)} exported.`);
    } catch {
      setError("The file could not be made. Try again.");
    }
    setBusy(false);
  }

  const n = picked.size;
  return (
    <>
      {error && <p className="notice-bad" role="alert">{error}</p>}
      {refused.length > 0 && (
        <div className="notice-bad" role="alert">
          <p><b>{many(refused.length)} {refused.length === 1 ? "was" : "were"} left as {refused.length === 1 ? "it was" : "they were"}.</b> They are still chosen below.</p>
          <ul>
            {refused.map((r) => (
              <li key={r.slug}><Link href={`/admin/projects/${r.slug}`} prefetch={false}>{r.name}</Link>: {r.reasons.length ? r.reasons.join(" ") : r.error}</li>
            ))}
          </ul>
          <button type="button" className="linkbtn" onClick={() => setRefused([])}>Close this list</button>
        </div>
      )}
      <DataTable label="Projects" stack columns={columns} rows={rows} empty={empty} order={{ path: "/admin/projects", params, usual: "name" }} pick={{ picked, toggle, toggleAll }} />
      <BulkBar count={n} total={total} offerAll={n < total && rows.every((r) => picked.has(r.id))} onAll={() => void chooseAll()} onClear={() => setPicked(new Set())} progress={progress} busy={busy}>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ action: "publish" }, "published", `Publish ${many(n)}? Any that are not complete are left as they are.`)}>Publish</button>
        <button type="button" className="btn btn-small btn-quiet" disabled={busy} onClick={() => void run({ action: "unpublish" }, "unpublished", `Take ${many(n)} off the public site?`)}>Unpublish</button>
        <BulkChoice label="Set tier" go={`Set tier for ${many(n)}`} disabled={busy} onGo={(f) => void run({ action: "tier", tier: f.get("tier") as Tier, reason: String(f.get("reason") ?? "") }, "changed")}>
          <label className="field">Tier
            <select name="tier" value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
              <option value="full">Full: prices and cost sheet</option><option value="register">Register: MahaRERA facts only</option><option value="held">Held: no public page</option>
            </select>
          </label>
          {tier === "held" && <label className="field">Reason<input type="text" name="reason" required maxLength={300} /></label>}
        </BulkChoice>
        <BulkChoice label="Set area" go={`Set area for ${many(n)}`} disabled={busy} onGo={(f) => void run({ action: "area", node: String(f.get("node")) }, "moved")}>
          <label className="field">Area<select name="node" required defaultValue=""><option value="" disabled>Choose an area</option>{areas.map((a) => <option key={a.slug} value={a.slug}>{a.name}</option>)}</select></label>
        </BulkChoice>
        <button type="button" className="btn btn-small btn-quiet" disabled={busy} onClick={() => void run({ action: "checked" }, "marked as checked today", `Mark the prices of ${many(n)} as checked today? Do this only if you have checked them.`)}>Checked today</button>
        <button type="button" className="btn btn-small btn-quiet" disabled={busy} onClick={() => void exportCsv()}>Export CSV</button>
      </BulkBar>
    </>
  );
}
