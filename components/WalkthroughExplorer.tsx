"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { createWalkthrough } from "@/lib/walkthrough/engine";
import type { ViewState, Walkthrough } from "@/lib/walkthrough/types";

const VIEWS = [["walk", "Walk"], ["dollhouse", "Dollhouse"], ["plan", "Plan"]] as const;
const LEVELS = [["deck", "Whole site"], ["ground", "Ground level"]] as const;
const PAUSE_MS = 2600;
const STEP = Math.PI / 6;

export function WalkthroughExplorer({ project }: { project: Walkthrough }) {
  const { site, floor } = project;
  const [state, setState] = useState<ViewState>({ level: "site", siteLevel: "deck", item: null, wing: null, flat: null, view: "walk", room: "" });
  const [model, setModel] = useState<"waiting" | "ready" | "failed">("waiting");
  const [playing, setPlaying] = useState(false);
  const [arrived, setArrived] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const compass = useRef<HTMLSpanElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const engine = useRef<ReturnType<typeof createWalkthrough> | null>(null);
  const latest = useRef(state);
  const choose = useRef<(id: string) => void>(() => {});

  const { level, siteLevel, item, wing, flat, view, room } = state;
  const chosenFlat = floor.flats.find((f) => f.no === flat);
  const unit = chosenFlat?.unit;
  const rooms = useMemo(() => unit?.rooms ?? [], [unit]);
  const at = rooms.findIndex((r) => r.id === room);
  const chosenWing = site.wings.find((w) => w.id === wing);

  const patch = (next: Partial<ViewState>) => setState((s) => ({ ...s, ...next }));

  /** On a phone the lists sit below the model, so picking from one brings the model back into view. */
  function reveal() {
    if (!matchMedia("(max-width: 860px)").matches) return;
    stage.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }
  function pickItem(id: string) {
    const found = site.items.find((i) => i.id === id);
    if (found) patch({ item: item === id ? null : id, wing: null, siteLevel: found.level });
  }
  function pickFlat(no: number) {
    patch({ flat: flat === no ? null : no });
  }
  function go(id: string) {
    setPlaying(false);
    setArrived(null);
    patch({ room: id });
  }
  /** Moves between levels, and puts the reader at the top of the new panel. */
  function open(next: Partial<ViewState>) {
    setPlaying(false);
    setArrived(null);
    patch(next);
    heading.current?.focus({ preventScroll: true });
    reveal();
  }
  const enterFlat = (no: number) => {
    const first = floor.flats.find((f) => f.no === no)?.unit?.rooms[0];
    if (first) open({ level: "flat", flat: no, view: "walk", room: first.id });
  };
  function play() {
    if (playing) return setPlaying(false);
    if (at === rooms.length - 1) {
      setArrived(null);
      patch({ room: rooms[0].id });
    }
    setPlaying(true);
  }

  useEffect(() => {
    choose.current = (id) => {
      const [kind, key] = id.split(":");
      if (kind === "wing") patch({ wing: key, item: null });
      else if (kind === "flat") patch({ flat: Number(key) });
      else if (level === "site") pickItem(id);
      else if (level === "flat") go(id);
    };
  });

  useEffect(() => {
    latest.current = state;
    engine.current?.set(state);
  }, [state]);

  // The 3D library is fetched only when the model is about to come into view.
  useEffect(() => {
    let dead = false;
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      import("@/lib/walkthrough/engine")
        .then((m) => {
          if (dead || !host.current || !labels.current || !compass.current) return;
          engine.current = m.createWalkthrough({
            host: host.current, labels: labels.current, compass: compass.current, project, state: latest.current,
            onPick: (id) => choose.current(id),
            onArrive: setArrived,
            onLook: () => setPlaying(false),
          });
          setModel("ready");
        })
        .catch(() => { if (!dead) setModel("failed"); });
    }, { rootMargin: "300px 0px" });
    near.observe(host.current!);
    return () => {
      dead = true;
      near.disconnect();
      engine.current?.dispose();
      engine.current = null;
    };
  }, [project]);

  // Play tour: stop a moment in each room, then walk on.
  useEffect(() => {
    if (!playing || arrived !== room) return;
    const wait = setTimeout(() => {
      const next = rooms[at + 1];
      if (!next) return setPlaying(false);
      setArrived(null);
      setState((s) => ({ ...s, room: next.id }));
    }, PAUSE_MS);
    return () => clearTimeout(wait);
  }, [playing, arrived, room, rooms, at]);

  const picture = level === "site"
    ? `3D model of ${project.name}, ${siteLevel === "deck" ? "whole site" : "ground level"}`
    : level === "floor" ? `3D model of ${floor.title}` : `3D model of apartment ${flat}, ${view} view, ${rooms[at]?.name.toLowerCase()}`;
  const walkthroughs = floor.flats.filter((f) => f.unit).map((f) => f.no);

  return (
    <div className="tour wk">
      <div ref={stage} className="tour-stage">
        <div className="tour-bar">
          {level === "site" && (
            <div className="seg" role="group" aria-label="Level">
              {LEVELS.map(([key, name]) => (
                <button key={key} aria-pressed={siteLevel === key} onClick={() => patch({ siteLevel: key, item: null })}>{name}</button>
              ))}
            </div>
          )}
          {level === "floor" && <button className="btn btn-quiet" onClick={() => open({ level: "site", flat: null })}>Back to the site</button>}
          {level === "flat" && (
            <>
              <button className="btn btn-quiet" onClick={() => open({ level: "floor" })}>Back to the floor</button>
              <div className="seg" role="group" aria-label="View">
                {VIEWS.map(([key, name]) => (
                  <button key={key} aria-pressed={view === key} onClick={() => { setPlaying(false); setArrived(null); patch({ view: key }); }}>{name}</button>
                ))}
              </div>
            </>
          )}
        </div>
        <div ref={host} className="tour-canvas" role={model === "ready" ? "img" : undefined} aria-label={model === "ready" ? picture : undefined}>
          {model === "waiting" && <p className="tour-note">Loading the 3D model</p>}
          {model === "failed" && <p className="tour-note">The 3D model could not be shown in this browser. Everything it covers is still listed on this page, with each room&rsquo;s printed size.</p>}
          <div ref={labels} className="wk-labels" />
          {level === "flat" && model === "ready" && <div className="wk-room">{rooms[at]?.name}</div>}
          <div className="wk-north" hidden={model !== "ready"}>
            <span ref={compass}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 2 18 20 12 16 6 20Z" /></svg></span>
            North
          </div>
        </div>
        <div className="wk-controls">
          {level === "flat" && view === "walk" && (
            <div className="wk-tour">
              <button className="btn btn-quiet" disabled={at <= 0} onClick={() => go(rooms[at - 1].id)}>Previous room</button>
              <button className="btn" disabled={model !== "ready"} onClick={play}>{playing ? "Pause tour" : "Play tour"}</button>
              <button className="btn btn-quiet" disabled={at >= rooms.length - 1} onClick={() => go(rooms[at + 1].id)}>Next room</button>
            </div>
          )}
          <div className="wk-turn" role="group" aria-label="Move the view">
            <button className="btn btn-quiet" disabled={model !== "ready"} onClick={() => { setPlaying(false); engine.current?.turn(STEP); }}>Turn left</button>
            <button className="btn btn-quiet" disabled={model !== "ready"} onClick={() => { setPlaying(false); engine.current?.turn(-STEP); }}>Turn right</button>
            {!(level === "flat" && view === "walk") && (
              <>
                <button className="btn btn-quiet" disabled={model !== "ready"} onClick={() => engine.current?.zoom(1.4)}>Zoom in</button>
                <button className="btn btn-quiet" disabled={model !== "ready"} onClick={() => engine.current?.zoom(1 / 1.4)}>Zoom out</button>
              </>
            )}
          </div>
          <p className="small muted">
            {level === "flat" && view === "walk" ? "Drag sideways to look around." : level === "site" ? "Drag to turn the model. Tap a wing or an amenity to pick it." : level === "floor" ? "Drag to turn the model. Tap a flat to pick it." : "Drag to turn the model. Tap a room to pick it."}
          </p>
        </div>
      </div>

      <div className="tour-panel">
        {level === "site" && (
          <>
            <div>
              <h2 ref={heading} tabIndex={-1}>The site</h2>
              <p className="small muted">Four wings around a raised eco-deck. Pick a wing or an amenity to find it on the model.</p>
            </div>
            <div>
              <div className="seg" role="group" aria-label="Wing">
                {site.wings.map((w) => <button key={w.id} aria-pressed={wing === w.id} onClick={() => patch({ wing: wing === w.id ? null : w.id, item: null })}>{w.name}</button>)}
              </div>
              <div className="wk-pick" aria-live="polite">
                {chosenWing && <p><b>{chosenWing.name}.</b> {chosenWing.note}</p>}
              </div>
              {chosenWing?.enter && <button className="btn" onClick={() => open({ level: "floor", item: null, flat: null })}>See the flats in {chosenWing.name}</button>}
            </div>
            {LEVELS.map(([key]) => (
              <div key={key}>
                <h3>{key === "deck" ? "On the eco-deck" : "At ground level"}</h3>
                <ul className="wk-legend">
                  {site.items.filter((i) => i.level === key).map((i) => (
                    <li key={i.id}><button aria-pressed={item === i.id} onClick={() => { pickItem(i.id); reveal(); }}><i>{i.no}</i>{i.name}</button></li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}

        {level === "floor" && (
          <>
            <div>
              <h2 ref={heading} tabIndex={-1}>{floor.title}</h2>
              <p className="small muted">{floor.note} Flats {walkthroughs.slice(0, -1).join(", ")} and {walkthroughs.at(-1)} can be walked through.</p>
            </div>
            <ul className="tour-flats">
              {floor.flats.map((f) => (
                <li key={f.no} className={flat === f.no ? "is-on" : undefined}>
                  <button aria-expanded={flat === f.no} onClick={() => pickFlat(f.no)}>
                    <i style={{ background: f.unit ? "#9cc7bf" : "#dfe5e1" }} />
                    <span><b>Apartment {f.no}</b>, {f.type}</span>
                  </button>
                  {flat === f.no && (
                    <div className="tour-flat">
                      {f.unit
                        ? <button className="btn" onClick={() => enterFlat(f.no)}>Walk through apartment {f.no}</button>
                        : <p>The walkthrough for this flat is not built yet.</p>}
                      {f.tour && <Link className="btn btn-quiet" href={`/walkthrough/${project.slug}/${f.tour.slug}`}>See it furnished and lit</Link>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {level === "flat" && chosenFlat && (
          <>
            <div>
              <h2 ref={heading} tabIndex={-1}>Apartment {flat}</h2>
              <p className="small muted">{chosenFlat.type}, Wing A. Sizes are as printed on the floor plan. Pick a room to {view === "walk" ? "walk there" : "find it on the model"}.</p>
              {chosenFlat.tour && <p className="wk-furnished"><Link className="btn" href={`/walkthrough/${project.slug}/${chosenFlat.tour.slug}`}>See it furnished and lit</Link></p>}
            </div>
            <ol className="wk-rooms">
              {rooms.map((r) => (
                <li key={r.id}>
                  <button aria-current={r.id === room ? "true" : undefined} onClick={() => { go(r.id); reveal(); }}>
                    <b>{r.name}</b>
                    <span>{r.metres}</span>
                    <span>{r.feet}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
