"use client";

import { useEffect, useRef, useState } from "react";

interface Ev { type: string; slug: string | null; project: string | null; meta: Record<string, unknown> | null; at: string }
interface Lead {
  id: string; phone: string; sample: boolean; createdAt: string; lastSeen: string;
  consentContact: boolean; consentAlerts: boolean;
  window: { open: boolean; daysLeft: number };
  score: number; reasons: { label: string; points: number }[];
  projects: string[]; timeline: Ev[];
}
interface Data { leads: Lead[]; anonymous: number; at: string }

const POLL_MS = 3000;
const KEY_EVENTS = new Set(["login", "cost_sheet", "callback"]);

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  return `${Math.round(s / 86400)} days ago`;
}
function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
function phone(p: string): string {
  return `${p.slice(0, 5)} ${p.slice(5)}`;
}

function describe(e: Ev): string {
  const m = e.meta ?? {};
  switch (e.type) {
    case "project_view": return `Opened ${e.project ?? "a project"}`;
    case "long_view": return `Spent over a minute on ${e.project ?? "a project"}`;
    case "investor_view": return `Checked rent and yield on ${e.project ?? "a project"}`;
    case "cost_sheet": return `Downloaded the cost sheet for ${e.project ?? "a project"}${m.bhk ? ` (${m.bhk} BHK, floor ${m.floor})` : ""}`;
    case "callback": return `Asked for a ${m.channel === "whatsapp" ? "WhatsApp chat" : "call back"}${e.project ? ` about ${e.project}` : ""}`;
    case "compare": return "Compared two projects";
    case "login": return "Verified their mobile number";
    case "search": {
      const bits = [m.bhk ? `${m.bhk} BHK` : "", m.budget ? `up to ₹${Number(m.budget) / 100000} L` : "", m.status && m.status !== "any" ? String(m.status).replace(/-/g, " ") : "", m.node && m.node !== "all" ? `in ${String(m.node)[0].toUpperCase()}${String(m.node).slice(1)}` : ""].filter(Boolean);
      return bits.length ? `Searched for ${bits.join(", ")}` : "Cleared their search filters";
    }
    default: return e.type;
  }
}

function contactLine(l: Lead): { ok: boolean; text: string } {
  if (!l.consentContact) return { ok: false, text: "Do not contact. They did not agree to calls or WhatsApp." };
  if (!l.window.open) return { ok: false, text: "Wait for a new enquiry. The seven-day window after their last one has closed." };
  return { ok: true, text: `Can be contacted. ${l.window.daysLeft} ${l.window.daysLeft === 1 ? "day" : "days"} left in the seven-day window.` };
}

export function Desk() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(0);
  const known = useRef<Set<string> | null>(null);
  const [locked, setLocked] = useState(false);
  const [key, setKey] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const saved = sessionStorage.getItem("desk-key") ?? "";
        const res = await fetch("/api/desk", { cache: "no-store", headers: saved ? { "x-desk-key": saved } : {} });
        const body = await res.json();
        if (stop) return;
        if (res.status === 401) {
          setLocked(true);
          if (saved) setError(body.error);
          return clearInterval(t);
        }
        if (!res.ok) return setError(body.error ?? "The desk could not load.");
        setLocked(false);
        const d = body as Data;
        if (known.current) {
          const added = d.leads.filter((l) => !known.current!.has(l.id)).map((l) => l.id);
          if (added.length) {
            setFresh(new Set(added));
            setPicked(added[0]); // a lead that has just verified jumps to the front
          }
        }
        known.current = new Set(d.leads.map((l) => l.id));
        setData(d);
        setNow(Date.now());
        setError("");
      } catch {
        if (!stop) setError("Lost the connection. Retrying.");
      }
    }
    const t = setInterval(load, POLL_MS);
    load();
    return () => { stop = true; clearInterval(t); };
  }, [attempt]);

  if (locked)
    return (
      <main className="page">
        <h1>Sales desk</h1>
        <form className="picker" style={{ gridTemplateColumns: "minmax(0, 320px) auto", justifyContent: "start" }} onSubmit={(e) => { e.preventDefault(); sessionStorage.setItem("desk-key", key); setError(""); setAttempt((n) => n + 1); }}>
          <label className="field">Desk key
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required />
          </label>
          <button className="btn">Open the desk</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </main>
    );

  if (!data) return <main className="page"><h1>Sales desk</h1><p className="muted" style={{ marginTop: "1rem" }}>{error || "Loading leads."}</p></main>;

  const lead = data.leads.find((l) => l.id === picked) ?? data.leads[0];
  const reachable = data.leads.filter((l) => contactLine(l).ok).length;

  return (
    <main className="desk">
      <div className="desk-list">
        <div className="desk-top">
          <h1>Sales desk</h1>
          <p>
            {data.leads.length} leads, {reachable} can be contacted today. {data.anonymous} unverified {data.anonymous === 1 ? "visitor" : "visitors"} in the last 24 hours.
          </p>
          <p><span className="live"><i />Updates every {POLL_MS / 1000} seconds</span>{error && <span className="error"> {error}</span>}</p>
        </div>
        {data.leads.length === 0 && <p className="empty">No leads yet. They appear here the moment someone verifies a mobile number.</p>}
        {data.leads.map((l) => (
          <button key={l.id} className={`lead${fresh.has(l.id) ? " is-new" : ""}`} aria-current={lead?.id === l.id} onClick={() => setPicked(l.id)}>
            <span className="board score">{l.score}</span>
            <span>
              <span className="lead-phone">
                {phone(l.phone)}
                {l.sample && <span className="tag">Sample</span>}
                {fresh.has(l.id) && <span className="tag tag-ok">New</span>}
              </span>
              <span className="lead-why">{l.reasons[0]?.label ?? "Signed in, nothing else yet"}{l.projects[0] ? `. Most viewed: ${l.projects[0]}` : ""}</span>
              <span className="lead-why">Last seen {ago(l.lastSeen, now)}</span>
            </span>
          </button>
        ))}
      </div>

      {lead && (
        <div className="desk-detail">
          <h2>{phone(lead.phone)}</h2>
          <div className="desk-row">
            <span className={contactLine(lead).ok ? "tag tag-ok" : "tag tag-stop"}>{contactLine(lead).ok ? "Can contact" : "Do not contact"}</span>
            <span className="tag">{lead.consentAlerts ? "Wants price alerts" : "No alerts"}</span>
            {lead.sample && <span className="tag">Sample lead</span>}
            <span className="muted small">First verified {when(lead.createdAt)}</span>
          </div>

          <div className={`window${contactLine(lead).ok ? "" : " is-closed"}`}>
            <p><b>{contactLine(lead).text}</b></p>
            {contactLine(lead).ok && !lead.sample && (
              <div className="desk-row" style={{ margin: "0.7rem 0 0" }}>
                <a className="btn btn-small" href={`tel:+91${lead.phone}`}>Call</a>
                <a className="btn btn-quiet btn-small" href={`https://wa.me/91${lead.phone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
              </div>
            )}
          </div>

          <h3 style={{ marginBottom: "0.5rem" }}>Why this score</h3>
          <ul className="reasons">
            {lead.reasons.map((r) => <li key={r.label}><span>{r.label}</span><span>+{r.points}</span></li>)}
            {lead.reasons.length === 0 && <li><span>No scoring activity yet</span><span>0</span></li>}
            <li><span>Score</span><span>{lead.score}</span></li>
          </ul>

          {lead.projects.length > 0 && (
            <p><b>Projects viewed:</b> {lead.projects.join(", ")}</p>
          )}

          <h3 style={{ margin: "1.25rem 0 0.75rem" }}>Everything they did, newest first</h3>
          <ol className="timeline">
            {[...lead.timeline].reverse().map((e, i) => (
              <li key={i} className={KEY_EVENTS.has(e.type) ? "is-key" : undefined}>
                <time dateTime={e.at}>{when(e.at)}</time>
                {describe(e)}
              </li>
            ))}
          </ol>
          <p className="small muted" style={{ marginTop: "1rem" }}>Activity from before they signed in is included: it was recorded against their browser and joined to the number once verified.</p>
        </div>
      )}
    </main>
  );
}
