"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { compareHref, MAX_COMPARE } from "@/lib/compare";

const NTH = ["First", "Second", "Third", "Fourth"];

/** Two projects are needed; a third and a fourth are offered once the ones before them are chosen. */
export function ComparePicker({ options, picked = [] }: { options: { slug: string; label: string }[]; picked?: string[] }) {
  const router = useRouter();
  const [slots, setSlots] = useState<string[]>(() => Array.from({ length: MAX_COMPARE }, (_, i) => picked[i] ?? ""));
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
            <option value="">{i > 1 ? "None" : "Choose a project"}</option>
            {options.map((o) => <option key={o.slug} value={o.slug} disabled={o.slug !== value && chosen.includes(o.slug)}>{o.label}</option>)}
          </select>
        </label>
      ))}
      <button className="btn" disabled={!ok}>Compare</button>
    </form>
  );
}
