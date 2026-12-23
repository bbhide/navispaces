"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyFilters, cardPrice, PAGE_SIZE, possessionText, priceRange, type FilterState } from "@/lib/filters";
import { bhkList, distance } from "@/lib/format";
import { unpackPins, type Pins } from "@/lib/pins";
import { credit } from "@/lib/publish";
import { track } from "@/lib/track";
import type { Card } from "@/lib/types";
import { CompareToggle } from "./Compare";
import { Elevation } from "./Elevation";
import { MapView } from "./MapView";
import { Pager } from "./Pager";
import { SaveButton } from "./SaveButton";

const BUDGETS = [[0, "Any budget"], [5000000, "Up to ₹50 L"], [7500000, "Up to ₹75 L"], [10000000, "Up to ₹1 Cr"], [15000000, "Up to ₹1.5 Cr"]] as const;

/** More areas than this do not fit in a row of buttons, so they become a list to choose from. */
const MAX_AREA_BUTTONS = 4;

interface Props {
  /** The projects on this page of the list. The rest arrive from /api/pins once the page is open. */
  cards: Card[];
  /** How many projects the unfiltered list holds over all its pages, and their price range. */
  total: number;
  range: string;
  path: string;
  page: number;
  pages: number;
  initial: FilterState;
  heading: string;
  areas?: { slug: string; name: string }[];
  lockNode?: boolean;
  embedded?: boolean;
}

export function Search({ cards, total, range, path, page, pages, initial, heading, areas = [], lockNode, embedded }: Props) {
  const [f, setF] = useState<FilterState>(initial);
  const [selected, setSelected] = useState<string | null>(null);
  // Phones show either the map with a strip of cards, or the full list. Wider screens show both and ignore this.
  const [view, setView] = useState<"map" | "list">("map");
  // Every public project, or null until it has loaded. Until then the map and the filters work on this page's own.
  const [pins, setPins] = useState<Card[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(PAGE_SIZE);
  useEffect(() => {
    const gone = new AbortController();
    fetch("/api/pins", { signal: gone.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Pins) => setPins(unpackPins(d)))
      .catch(() => { if (!gone.signal.aborted) setFailed(true); });
    return () => gone.abort();
  }, []);
  const shown = useMemo(() => applyFilters(pins ?? cards, f), [pins, cards, f]);
  // Until a filter is touched, the list is the page the server sent, with links to the other pages.
  const untouched = (Object.keys(initial) as (keyof FilterState)[]).every((k) => f[k] === initial[k]);
  const listed = untouched ? cards : shown.slice(0, more);
  // A pin can belong to a project further down than the list reaches. Its card then goes first.
  const extra = selected && !listed.some((c) => c.slug === selected) ? shown.find((c) => c.slug === selected) : undefined;
  const rows = extra ? [extra, ...listed] : listed;
  const count = untouched ? total : shown.length;
  const partial = !untouched && !pins && total > cards.length;
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const quiet = useRef(false);
  const quietTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function change(patch: Partial<FilterState>) {
    const next = { ...f, ...patch };
    setF(next);
    setMore(PAGE_SIZE);
    // A name that leaves one project selects it, so the map goes straight there.
    const found = next.q.trim() ? applyFilters(pins ?? cards, next) : [];
    setSelected(found.length === 1 ? found[0].slug : null);
    hush(600);
    list.current?.scrollTo({ left: 0, top: 0 });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => track("search", null, { ...next }), 1200);
  }
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(settle.current); clearTimeout(quietTimer.current); }, []);

  /** Scrolling the strip from code must not count as the visitor swiping to a card. */
  function hush(ms: number) {
    quiet.current = true;
    clearTimeout(quietTimer.current);
    quietTimer.current = setTimeout(() => { quiet.current = false; }, ms);
  }

  /** Brings a project's card into view: down the list on wide screens, along the strip on phones. */
  function reveal(slug: string, behavior: ScrollBehavior) {
    hush(700);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.current?.querySelector(`[data-slug="${slug}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: still ? "auto" : behavior });
  }

  function select(slug: string) {
    setSelected(slug);
    // Wait for the list to draw, in case this project's card was not in it.
    requestAnimationFrame(() => reveal(slug, "smooth"));
  }

  /** A tap on a card. From the phone's list this also goes back to the map, where the effect below finds the card. */
  function pick(slug: string) {
    setSelected(slug);
    if (view === "list") setView("map");
    else reveal(slug, "smooth");
  }

  useEffect(() => {
    if (view === "map" && selected) reveal(selected, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  /** On phones the cards are a sideways strip: the card swiped to the middle becomes the selected project. */
  function onStripScroll() {
    const el = list.current;
    if (!el || el.scrollWidth <= el.clientWidth + 8) return; // not a sideways strip
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      if (quiet.current) return;
      const box = el.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      let best: string | null = null;
      let gap = Infinity;
      el.querySelectorAll<HTMLElement>("[data-slug]").forEach((card) => {
        const r = card.getBoundingClientRect();
        const d = Math.abs(r.left + r.width / 2 - middle);
        if (d < gap) { gap = d; best = card.dataset.slug ?? null; }
      });
      if (best) setSelected(best);
    }, 140);
  }

  // Under the page's h1 on the home page, and under this list's own h2 inside an area page.
  const Name = embedded ? "h3" : "h2";

  return (
    <div className={embedded ? "search search-embedded" : "search"} data-view={view}>
      <div className="search-list">
        <div className="search-top">
          {embedded ? <h2 style={{ fontSize: "1.4rem", marginBottom: "0.75rem" }}>{heading}</h2> : <h1>{heading}</h1>}
          <div className="filters">
            <label className="field name-search">
              <span>Project or builder name</span>
              <input
                type="search" value={f.q} onChange={(e) => change({ q: e.target.value })}
                placeholder="Search by project or builder name" autoComplete="off" spellCheck={false} enterKeyHint="search"
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />
            </label>
            {!lockNode && areas.length > MAX_AREA_BUTTONS && (
              <label className="field name-search">
                <span>Area</span>
                <select value={f.node} onChange={(e) => change({ node: e.target.value })}>
                  <option value="all">All areas</option>
                  {areas.map((a) => <option key={a.slug} value={a.slug}>{a.name}</option>)}
                </select>
              </label>
            )}
            {!lockNode && areas.length <= MAX_AREA_BUTTONS && (
              <div className="seg" role="group" aria-label="Area">
                {[{ slug: "all", name: "All" }, ...areas].map(({ slug: key, name: label }) => (
                  <button key={key} aria-pressed={f.node === key} onClick={() => change({ node: key })}>{label}</button>
                ))}
              </div>
            )}
            <label className="field">
              <span>Bedrooms</span>
              <select value={f.bhk} onChange={(e) => change({ bhk: Number(e.target.value) })}>
                <option value={0}>Any BHK</option><option value={1}>1 BHK</option><option value={2}>2 BHK</option><option value={3}>3 BHK</option>
              </select>
            </label>
            <label className="field">
              <span>Budget</span>
              <select value={f.budget} onChange={(e) => change({ budget: Number(e.target.value) })}>
                {BUDGETS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Possession</span>
              <select value={f.status} onChange={(e) => change({ status: e.target.value })}>
                <option value="any">Any stage</option><option value="ready">Ready to move</option>
                <option value="under-construction">Under construction</option><option value="new-launch">New launch</option>
              </select>
            </label>
          </div>
        </div>
        <p className="count" aria-live="polite" style={{ margin: 0, maxWidth: "none" }}>
          {partial ? (
            <span>{failed ? `The full list did not load. Showing matches from this page only: ${count}.` : "Loading every project"}</span>
          ) : (
            <><span>{count} {count === 1 ? "project" : "projects"}</span><span>{untouched ? range : priceRange(shown)}</span></>
          )}
        </p>
        <div className="search-scroll" ref={list} onScroll={onStripScroll}>
          {rows.length === 0 && !(partial && !failed) && (
            <div className="empty">
              <p>{f.q.trim() ? `No project matches “${f.q.trim()}” with these filters.` : "No project matches all of these."}</p>
              <button className="btn btn-quiet" onClick={() => change({ bhk: 0, budget: 0, status: "any", q: "" })}>
                {f.q.trim() ? "Clear the name and filters" : "Clear bedrooms, budget and possession"}
              </button>
            </div>
          )}
          {rows.map((c) => (
            <article key={c.slug} className="card" data-slug={c.slug} aria-current={selected === c.slug} onClick={() => pick(c.slug)}>
              <Elevation towers={c.towers} floors={c.floors} />
              <div>
                <Name><Link href={`/projects/${c.slug}`}>{c.name}</Link></Name>
                <div className="card-price">{cardPrice(c) ?? "No asking price"}{c.tour3d && <> <span className="tag">3D tour</span></>}</div>
                <div className="card-facts">
                  <span>{c.bhks.length > 0 ? `${bhkList(c.bhks)} in` : "In"} {c.nodeName}{c.developer ? `, by ${c.developer}` : c.promoter ? `. ${credit(c)}` : ""}</span>
                  <span>{possessionText(c.status, c.possession)}{c.station ? `, ${distance(c.station.km)} to ${c.station.name} station` : ""}</span>
                </div>
                <div className="card-actions">
                  <Link href={`/projects/${c.slug}`} onClick={(e) => e.stopPropagation()}>{c.tier === "full" ? "See cost and details" : "See details"}</Link>
                  {c.tier === "full" && <CompareToggle slug={c.slug} name={c.name} />}
                  <SaveButton slug={c.slug} name={c.name} />
                </div>
              </div>
            </article>
          ))}
          {untouched ? (
            <Pager path={path} page={page} pages={pages} />
          ) : (
            shown.length > more && (
              <p className="pager">
                <button className="btn btn-quiet" onClick={() => setMore(more + PAGE_SIZE)}>Show more</button>
                <span className="muted">Showing {more} of {shown.length}</span>
              </p>
            )
          )}
        </div>
      </div>
      <div className="search-map">
        <MapView cards={shown} selected={selected} onSelect={select} />
      </div>
      {(count > 0 || view === "list") && (
        <button className="btn btn-small view-toggle" onClick={() => setView(view === "map" ? "list" : "map")}>
          {view === "map" ? `Show list (${count})` : "Show map"}
        </button>
      )}
    </div>
  );
}
