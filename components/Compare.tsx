"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";

interface Pick { slug: string; name: string }
interface CompareValue {
  picks: Pick[];
  has: (slug: string) => boolean;
  toggle: (p: Pick) => void;
  clear: () => void;
}
const Ctx = createContext<CompareValue | null>(null);
const KEY = "compare-picks";

export function useCompare(): CompareValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCompare must be used inside CompareProvider");
  return v;
}

const CHANGED = "compare-picks-changed";
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}
function read(): string {
  try { return localStorage.getItem(KEY) ?? "[]"; } catch { return "[]"; }
}

export function CompareProvider({ children }: { children: React.ReactNode }) {
  // The picks live in the browser's storage so they survive moving between pages and tabs.
  const raw = useSyncExternalStore(subscribe, read, () => "[]");
  const picks = useMemo<Pick[]>(() => {
    try {
      const saved = JSON.parse(raw);
      return Array.isArray(saved) ? saved.slice(0, 2) : [];
    } catch {
      return [];
    }
  }, [raw]);
  const save = (next: Pick[]) => {
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
    window.dispatchEvent(new Event(CHANGED));
  };
  const has = useCallback((slug: string) => picks.some((p) => p.slug === slug), [picks]);
  const toggle = (p: Pick) => {
    if (has(p.slug)) save(picks.filter((x) => x.slug !== p.slug));
    else save([...picks, p].slice(-2)); // a third pick replaces the oldest
  };
  return (
    <Ctx value={{ picks, has, toggle, clear: () => save([]) }}>
      {children}
      {picks.length > 0 && (
        <div className="tray" role="region" aria-label="Comparison">
          <span className="tray-names">
            {picks.length === 1 ? `${picks[0].name} picked. Pick one more to compare.` : `${picks[0].name} and ${picks[1].name}`}
          </span>
          <button className="btn btn-quiet btn-small" onClick={() => save([])}>Clear</button>
          {picks.length === 2 && (
            <Link className="btn btn-small" href={`/compare?a=${picks[0].slug}&b=${picks[1].slug}`}>Compare these two</Link>
          )}
        </div>
      )}
    </Ctx>
  );
}

export function CompareToggle({ slug, name, as = "check" }: Pick & { as?: "check" | "button" }) {
  const { has, toggle } = useCompare();
  const on = has(slug);
  if (as === "button")
    return (
      <button className="btn btn-quiet" aria-pressed={on} onClick={() => toggle({ slug, name })}>
        {on ? "Remove from comparison" : "Add to comparison"}
      </button>
    );
  return (
    <label className="check" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={on} onChange={() => toggle({ slug, name })} />
      <span>Compare</span>
    </label>
  );
}
