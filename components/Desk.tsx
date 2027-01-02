"use client";

import { useEffect, useState } from "react";
import { Range } from "@/app/admin/_ui/Pager";
import { LeadDetail } from "./desk/LeadDetail";
import { STATUSES, statusName, type DeskLead, type DeskPage } from "./desk/types";
import { ago, deskFetch } from "./desk/words";

const POLL_MS = 15_000;
/** Every so often the whole page is read again, so contact windows that closed with time alone are caught too. */
const FULL_EVERY = 20;

const byRank = (a: DeskLead, b: DeskLead) => b.score - a.score || b.lastSeen.localeCompare(a.lastSeen);

function merge(old: DeskLead[], changed: DeskLead[]): DeskLead[] {
  const fresh = new Map(changed.map((l) => [l.id, l]));
  return old.map((l) => fresh.get(l.id) ?? l).sort(byRank);
}

export function Desk({ initialLead }: { initialLead?: string }) {
  const [data, setData] = useState<DeskPage | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string | null>(initialLead ?? null);
  const [filters, setFilters] = useState({ status: "", owner: "", search: "" });
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState("");
  const [now, setNow] = useState(0);
  const [openedAt, setOpenedAt] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let cursor = "";
    let total = 0;
    let ids = new Set<string>();
    let reads = 0;
    const query = new URLSearchParams({ ...filters, page: String(page) });

    async function load(): Promise<void> {
      const full = !cursor || reads % FULL_EVERY === 0;
      reads++;
      try {
        const d = await deskFetch<DeskPage>(`/api/desk?${query}${full ? "" : `&since=${encodeURIComponent(cursor)}`}`);
        if (stop) return;
        // A different total means leads joined or left this list, which a list of changes cannot show in full.
        // On the first page, a changed lead that is not listed may have just climbed onto it.
        if (!full && (d.reload || d.total !== total || (page === 1 && d.leads.some((l) => !ids.has(l.id))))) {
          cursor = "";
          return load();
        }
        cursor = d.cursor;
        total = d.total;
        if (full) ids = new Set(d.leads.map((l) => l.id));
        if (full) setOpenedAt((t) => t || d.cursor);
        setData((old) => (full || !old ? d : { ...old, ...d, leads: merge(old.leads, d.leads) }));
        setNow(Date.now());
        setError("");
      } catch (e) {
        if (stop) return;
        setError((e as Error).message);
      }
      timer = setTimeout(load, POLL_MS);
    }
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, [filters, page]);

  function filter(next: Partial<typeof filters>) {
    setPage(1);
    setFilters((f) => ({ ...f, ...next }));
  }
  function search() {
    // A pasted number is cut to its ending here, so a whole number never leaves the browser in an address.
    const digits = typed.replace(/[\s+-]/g, "");
    filter({ search: /^\d{5,}$/.test(digits) ? digits.slice(-4) : typed.trim() });
  }
  async function exportCsv() {
    setExporting(true);
    try {
      const file = await deskFetch<Blob>("/api/desk/export", { method: "POST", body: filters });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = `navispaces-leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
    setExporting(false);
  }

  if (!data) return <p className="muted">{error || "Loading leads."}</p>;

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const filtered = Boolean(filters.status || filters.owner || filters.search);
  const staff = data.staff ?? [];

  return (
    <div className="desk">
      <div className="desk-list" id="leads">
        <div className="desk-top">
          <p>
            {data.total} {data.total === 1 ? "lead" : "leads"}{filtered ? " match" : ""}, {data.reachable} can be contacted today. {data.anonymous} unverified {data.anonymous === 1 ? "visitor" : "visitors"} in the last 24 hours.
          </p>
          <p><span className="live"><i />Updates every {POLL_MS / 1000} seconds</span></p>
          {error && <p className="error" role="alert">{error}</p>}
          <form className="desk-filters" onSubmit={(e) => { e.preventDefault(); search(); }}>
            <label className="field">Status
              <select value={filters.status} onChange={(e) => filter({ status: e.target.value })}>
                <option value="">Any</option>
                {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
            <label className="field">Owner
              <select value={filters.owner} onChange={(e) => filter({ owner: e.target.value })}>
                <option value="">Anyone</option>
                <option value="none">Nobody yet</option>
                {staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="field desk-search">Last digits or project name
              <input type="search" value={typed} onChange={(e) => { setTyped(e.target.value); if (!e.target.value) filter({ search: "" }); }} />
            </label>
            <button className="btn btn-quiet btn-small">Search</button>
          </form>
          {data.me?.role === "admin" && (
            <button className="btn btn-quiet btn-small" disabled={exporting || data.total === 0} onClick={exportCsv}>Export these leads (CSV)</button>
          )}
        </div>
        {data.leads.length === 0 && (
          <p className="empty">{filtered ? "No leads match these filters." : "No leads yet. They appear here the moment someone verifies a mobile number."}</p>
        )}
        {data.leads.map((l) => {
          const isNew = openedAt !== "" && l.createdAt > openedAt;
          return (
            <button key={l.id} className={`lead${isNew ? " is-new" : ""}`} aria-current={picked === l.id} onClick={() => setPicked(l.id)}>
              <span className="board score">{l.score}</span>
              <span>
                <span className="lead-phone">
                  {l.phone}
                  {l.sample && <span className="tag">Sample</span>}
                  {isNew && <span className="tag tag-ok">New</span>}
                  {l.waiting && <span className="tag tag-stop">Call back</span>}
                </span>
                <span className="lead-why">{statusName(l.status)}, {l.ownerName ?? "nobody owns it yet"}</span>
                <span className="lead-why">{l.reasons[0]?.label ?? "Signed in, nothing else yet"}{l.projects[0] ? `. Most interested in: ${l.projects[0]} (${l.interest})` : ""}</span>
                <span className="lead-why">{l.contact.ok ? "Can contact" : "Do not contact"}. Last seen {ago(l.lastSeen, now)}</span>
              </span>
            </button>
          );
        })}
        {data.total > 0 && (
          <nav className="pager desk-pages" aria-label="Pages of leads">
            <Range page={Math.min(page, pages)} size={data.pageSize} total={data.total} />
            {pages > 1 && (
              <span className="pager-steps">
                <button className="btn btn-quiet btn-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="btn btn-quiet btn-small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </span>
            )}
          </nav>
        )}
      </div>

      {picked ? (
        <LeadDetail
          key={picked}
          id={picked}
          version={data.leads.find((l) => l.id === picked)}
          staff={staff}
          onChange={(lead) => setData((d) => d && { ...d, leads: d.leads.map((l) => (l.id === lead.id ? lead : l)) })}
        />
      ) : (
        <div className="desk-detail"><p className="muted">Pick a lead to see what they did and to work it.</p></div>
      )}
    </div>
  );
}
