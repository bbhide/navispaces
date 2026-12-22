"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function ComparePicker({ options, a, b }: { options: { slug: string; label: string }[]; a?: string; b?: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(a ?? "");
  const [right, setRight] = useState(b ?? "");
  const ok = left && right && left !== right;
  return (
    <form className="picker" onSubmit={(e) => { e.preventDefault(); if (ok) router.push(`/compare?a=${left}&b=${right}`); }}>
      <label className="field">First project
        <select value={left} onChange={(e) => setLeft(e.target.value)}>
          <option value="">Choose a project</option>
          {options.map((o) => <option key={o.slug} value={o.slug}>{o.label}</option>)}
        </select>
      </label>
      <label className="field">Second project
        <select value={right} onChange={(e) => setRight(e.target.value)}>
          <option value="">Choose a project</option>
          {options.map((o) => <option key={o.slug} value={o.slug} disabled={o.slug === left}>{o.label}</option>)}
        </select>
      </label>
      <button className="btn" disabled={!ok}>Compare</button>
    </form>
  );
}
