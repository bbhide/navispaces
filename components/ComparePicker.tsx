"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { compareHref, MAX_COMPARE } from "@/lib/compare";
import { unpackPins, type Pins } from "@/lib/pins";

interface Option { slug: string; label: string }

const NTH = ["First", "Second", "Third", "Fourth"];

/**
 * Two projects are needed; a third and a fourth are offered once the ones before them are chosen. The full list to
 * choose from arrives once the page is open: written into the page it would be a megabyte.
 */
export function ComparePicker({ picked = [] }: { picked?: Option[] }) {
  const router = useRouter();
  const [slots, setSlots] = useState<string[]>(() => Array.from({ length: MAX_COMPARE }, (_, i) => picked[i]?.slug ?? ""));
  const [options, setOptions] = useState<Option[]>(picked);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    const gone = new AbortController();
    fetch("/api/pins", { signal: gone.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Pins) => {
        // As on the server: only a project with asking prices has an all-in cost to compare.
        const priced = unpackPins(d).filter((c) => c.tier === "full" && c.priceMin !== null);
        setOptions(priced.map((c) => ({ slug: c.slug, label: `${c.name}, ${c.nodeName}` })).sort((a, b) => a.label.localeCompare(b.label)));
        setState("ready");
      })
      .catch(() => { if (!gone.signal.aborted) setState("failed"); });
    return () => gone.abort();
  }, []);
  const chosen = slots.filter(Boolean);
  const shown = Math.min(MAX_COMPARE, Math.max(2, chosen.length + 1));
  const ok = chosen.length > 1;
  // Clearing a slot closes the gap, so the choices stay in order with no empty box between them.
  const set = (i: number, slug: string) => setSlots((now) => {
    const next = now.map((v, j) => (j === i ? slug : v)).filter(Boolean);
    return Array.from({ length: MAX_COMPARE }, (_, j) => next[j] ?? "");
  });
  return (
    <form className="picker" style={{ "--slots": shown } as React.CSSProperties} onSubmit={(e) => { e.preventDefault(); if (ok) router.push(compareHref(chosen)); }}>
      {slots.slice(0, shown).map((value, i) => (
        <label className="field" key={i}>{NTH[i]} project{i > 1 ? ", if you like" : ""}
          <select value={value} onChange={(e) => set(i, e.target.value)}>
            <option value="">{state === "loading" ? "Loading the projects" : i > 1 ? "None" : "Choose a project"}</option>
            {options.map((o) => <option key={o.slug} value={o.slug} disabled={o.slug !== value && chosen.includes(o.slug)}>{o.label}</option>)}
          </select>
        </label>
      ))}
      {state === "failed" && <p className="small muted" role="status">The list of projects did not load. Check your connection and open this page again.</p>}
      <button className="btn" disabled={!ok}>Compare</button>
    </form>
  );
}
