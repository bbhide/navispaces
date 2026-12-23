"use client";

import { useEffect, useRef, useState } from "react";
import { readTime } from "@/lib/interest";
import { STATUSES, type DeskDetail, type DeskLead, type DeskPerson } from "./types";
import { deskFetch, timelineLines, toolList, when } from "./words";

const KEY_EVENTS = new Set(["login", "cost_sheet", "callback"]);

/** One lead. `version` changes whenever the list hears that the lead changed, and the detail is read again. */
export function LeadDetail({ id, version, staff, onChange }: { id: string; version: DeskLead | undefined; staff: DeskPerson[]; onChange: (lead: DeskLead) => void }) {
  const [detail, setDetail] = useState<DeskDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState("");
  const [note, setNote] = useState("");
  const url = `/api/desk/leads/${encodeURIComponent(id)}`;

  useEffect(() => {
    let stop = false;
    deskFetch<DeskDetail>(url)
      .then((d) => { if (!stop) { setDetail(d); setError(""); } })
      .catch((e: Error) => { if (!stop) setError(e.message); });
    return () => { stop = true; };
  }, [url, version]);

  // On a phone the lead opens below the whole list, out of sight, so go to it.
  const box = useRef<HTMLDivElement>(null);
  const loaded = detail !== null;
  useEffect(() => {
    if (loaded && window.matchMedia("(max-width: 860px)").matches) box.current?.scrollIntoView();
  }, [loaded]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  const change = (body: { status?: string; ownerId?: number | null }) =>
    act(async () => {
      const { lead } = await deskFetch<{ lead: DeskLead }>(url, { method: "PATCH", body });
      setDetail((d) => d && { ...d, lead });
      onChange(lead);
    });
  const reveal = () =>
    act(async () => setNumber((await deskFetch<{ phone: string }>(`${url}/reveal`, { method: "POST", body: {} })).phone));
  const addNote = () =>
    act(async () => {
      const { note: added } = await deskFetch<{ note: DeskDetail["notes"][number] }>(`${url}/notes`, { method: "POST", body: { text: note } });
      setDetail((d) => d && { ...d, notes: [added, ...d.notes] });
      setNote("");
    });

  if (!detail) return <div className="desk-detail"><p className="muted">{error || "Loading the lead."}</p></div>;
  const { lead, interest, timeline, notes, crm } = detail;
  const shown = number && lead.contact.ok ? number : "";

  return (
    <div className="desk-detail" ref={box}>
      <p className="desk-back"><a href="#leads">Back to the list</a></p>
      <h2>{shown ? `${shown.slice(0, 5)} ${shown.slice(5)}` : lead.phone}</h2>
      <div className="desk-row">
        <span className={lead.contact.ok ? "tag tag-ok" : "tag tag-stop"}>{lead.contact.ok ? "Can contact" : "Do not contact"}</span>
        {lead.waiting && <span className="tag tag-stop">Waiting for a call back</span>}
        <span className="tag">{lead.consentAlerts ? "Wants price alerts" : "No alerts"}</span>
        {lead.sample && <span className="tag">Sample lead</span>}
        <span className="muted small">First verified {when(lead.createdAt)}</span>
      </div>
      {crm && <p className="muted small">{crm.text}{crm.at && `, ${when(crm.at)}`}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className={`window${lead.contact.ok ? "" : " is-closed"}`}>
        <p><b>{lead.contact.text}</b></p>
        {lead.contact.ok && !lead.sample && (
          <div className="desk-row desk-reach">
            {shown ? (
              <>
                <a className="btn btn-small" href={`tel:+91${shown}`}>Call</a>
                <a className="btn btn-quiet btn-small" href={`https://wa.me/91${shown}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
              </>
            ) : (
              <>
                <button className="btn btn-small" disabled={busy} onClick={reveal}>Show the number</button>
                <span className="muted small">Your name is recorded when you open a number.</span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="desk-work">
        <label className="field">Status
          <select value={lead.status} disabled={busy} onChange={(e) => change({ status: e.target.value })}>
            {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
        <label className="field">Owner
          <select value={lead.ownerId ?? ""} disabled={busy} onChange={(e) => change({ ownerId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Nobody yet</option>
            {staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            {lead.ownerId !== null && !staff.some((p) => p.id === lead.ownerId) && <option value={lead.ownerId}>{lead.ownerName} (left)</option>}
          </select>
        </label>
      </div>

      <h3>Notes</h3>
      <form className="desk-note" onSubmit={(e) => { e.preventDefault(); addNote(); }}>
        <label className="field">Add a note
          <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} required />
        </label>
        <button className="btn btn-small" disabled={busy || !note.trim()}>Save note</button>
      </form>
      {notes.length === 0 && <p className="muted small">No notes yet. Notes cannot be edited or removed later.</p>}
      <ul className="desk-notes">
        {notes.map((n) => <li key={n.id}><p>{n.text}</p><span className="muted small">{n.author}, {when(n.at)}</span></li>)}
      </ul>

      <h3 className="desk-h">Why this score</h3>
      <ul className="reasons">
        {lead.reasons.map((r) => <li key={r.label}><span>{r.label}</span><span>+{r.points}</span></li>)}
        {lead.reasons.length === 0 && <li><span>No scoring activity yet</span><span>0</span></li>}
        <li><span>Score</span><span>{lead.score}</span></li>
      </ul>

      {interest.length > 0 && (
        <>
          <h3 className="desk-h">Interest by project</h3>
          <table className="conn-table desk-interest">
            <thead>
              <tr><th scope="col">Project</th><th scope="col">Interest</th><th scope="col">Time reading</th><th scope="col">Visits</th><th scope="col">Tools used</th><th scope="col">Last seen</th></tr>
            </thead>
            <tbody>
              {interest.map((i) => {
                const asked = [i.callback && "asked for a call back", i.costSheet && "opened the cost sheet", i.saved && "saved it"].filter(Boolean).join(", ");
                return (
                  <tr key={i.slug}>
                    <th scope="row">{i.project}{asked && <small className="muted">{asked[0].toUpperCase() + asked.slice(1)}</small>}</th>
                    <td data-label="Interest"><b>{i.level}</b></td>
                    <td data-label="Time reading">{i.seconds ? readTime(i.seconds) : "Not recorded"}</td>
                    <td data-label="Visits">{i.visits}, on {i.days} {i.days === 1 ? "day" : "days"}</td>
                    <td data-label="Tools used">{toolList(i) || "None"}</td>
                    <td data-label="Last seen">{when(i.lastSeen)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      <h3 className="desk-h">What they did, newest first</h3>
      <ol className="timeline">
        {timelineLines(timeline).map((e, i) => (
          <li key={i} className={KEY_EVENTS.has(e.type) ? "is-key" : undefined}>
            <time dateTime={e.at}>{when(e.at)}</time>
            {e.text}
          </li>
        ))}
      </ol>
      <p className="small muted desk-foot">
        {timeline.length >= 200 && "Only the latest 200 actions are shown. "}
        Activity from before they signed in is included: it was recorded against their browser and joined to the number once verified.
      </p>
    </div>
  );
}
