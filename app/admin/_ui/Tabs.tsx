"use client";

import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";

export interface Tab { id: string; name: string; /** Something on it stops the project being public. */ flag?: boolean; panel: ReactNode }

/**
 * After a save Next writes the address again as it last knew it, and it does not notice a link to a # on the same page.
 * Without telling it, a save would drop the # and jump back to the first tab. Its own replaceState is how it is told.
 */
const tell = (address: string) => window.history.replaceState(null, "", address);
const watch = (on: () => void) => {
  const changed = () => { tell(window.location.href); on(); };
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/**
 * One part of a long page at a time. The part is named after # in the address, so a link such as #prices opens it
 * from anywhere. Every part stays on the page, only out of sight, so what was typed on one is kept while looking at another.
 */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const hash = useSyncExternalStore(watch, () => window.location.hash.slice(1), () => "");
  const now = tabs.find((t) => t.id === hash) ?? tabs[0];
  const bar = useRef<HTMLDivElement>(null);
  const shown = useRef(now.id);
  useEffect(() => {
    if (shown.current === now.id) return;
    shown.current = now.id;
    bar.current?.querySelector(`#tab-${now.id}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // A link above or beside the tabs opened this one: bring its start into view if it is not.
    const top = bar.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.6) bar.current?.scrollIntoView();
  }, [now.id]);
  // In place of the present address, so Back leaves the project rather than walking through its tabs.
  const open = (id: string) => { tell(`#${id}`); window.dispatchEvent(new HashChangeEvent("hashchange")); };

  function keys(e: KeyboardEvent) {
    const at = tabs.indexOf(now);
    const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    open(tabs[to].id);
    bar.current?.querySelector<HTMLElement>(`#tab-${tabs[to].id}`)?.focus();
  }
  return (
    <div className="tabs">
      <div className="tabs-bar" role="tablist" aria-label={label} ref={bar} onKeyDown={keys}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-controls={t.id} aria-selected={t === now} tabIndex={t === now ? 0 : -1} onClick={() => open(t.id)}>
            {t.name}{t.flag && <span className="tabs-flag"><span className="sr"> (something is missing)</span></span>}
          </button>
        ))}
      </div>
      {tabs.map((t) => <div key={t.id} id={t.id} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden={t !== now}>{t.panel}</div>)}
    </div>
  );
}
