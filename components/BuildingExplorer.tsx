"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { bhkColour, floorPlate, priceOnFloor } from "@/lib/building";
import type { createBuilding, ViewState } from "@/lib/building3d";
import { price, rupees } from "@/lib/format";
import type { Charges } from "@/lib/cost";
import type { Project } from "@/lib/types";

export function BuildingExplorer({ project: p }: { project: Project & Charges }) {
  const plate = useMemo(() => floorPlate(p), [p]);
  const [state, setState] = useState<ViewState>({ level: "building", view: "side", tower: 0, floor: Math.min(p.floors, 8), flat: null });
  const [model, setModel] = useState<"waiting" | "ready" | "failed">("waiting");
  const host = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createBuilding> | null>(null);
  const latest = useRef(state);

  const { level, view, tower, floor, flat } = state;
  const patch = (next: Partial<ViewState>) => setState((s) => ({ ...s, ...next }));
  const toFloor = (n: number) => patch({ floor: Math.min(p.floors, Math.max(1, n)) });

  useEffect(() => {
    latest.current = state;
    scene.current?.set(state);
  }, [state]);

  // The 3D library is fetched only when the section is about to come into view.
  useEffect(() => {
    let dead = false;
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      import("@/lib/building3d")
        .then((m) => {
          if (dead || !host.current || !label.current) return;
          scene.current = m.createBuilding({
            host: host.current, label: label.current, plate, towers: p.towers, floors: p.floors, state: latest.current,
            onFloor: (t, f) => setState((s) => ({ ...s, tower: t, floor: f })),
            onFlat: (i) => setState((s) => ({ ...s, flat: i })),
          });
          setModel("ready");
        })
        .catch(() => { if (!dead) setModel("failed"); });
    }, { rootMargin: "300px 0px" });
    near.observe(host.current!);
    return () => {
      dead = true;
      near.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, [plate, p.towers, p.floors]);

  const types = [...new Set(plate.flats.map((f) => f.bhk))].sort((a, b) => a - b);
  const mix = types.map((b) => `${plate.flats.filter((f) => f.bhk === b).length} of ${b} BHK`).join(", ");
  const place = p.towers > 1 ? `Tower ${tower + 1}, floor ${floor}` : `Floor ${floor}`;
  const chosen = flat === null ? null : plate.flats[flat];

  return (
    <div className="tour" data-tool="building">
      <div className="tour-stage">
        <div className="tour-bar">
          <div className="seg" role="group" aria-label="What to show">
            <button aria-pressed={level === "building"} onClick={() => patch({ level: "building" })}>Building</button>
            <button aria-pressed={level === "floor"} onClick={() => patch({ level: "floor" })}>Floor {floor}</button>
          </div>
          {level === "floor" && (
            <div className="seg" role="group" aria-label="Camera">
              <button aria-pressed={view === "side"} onClick={() => patch({ view: "side" })}>Side view</button>
              <button aria-pressed={view === "top"} onClick={() => patch({ view: "top" })}>Top view</button>
            </div>
          )}
        </div>
        <div
          ref={host} className="tour-canvas" role={model === "ready" ? "img" : undefined}
          aria-label={model !== "ready" ? undefined : level === "building" ? `3D model of ${p.name} with ${place.toLowerCase()} highlighted` : `3D model of the flats on ${place.toLowerCase()}`}
        >
          {model === "waiting" && <p className="tour-note">Loading the 3D model</p>}
          {model === "failed" && <p className="tour-note">The 3D model could not be shown in this browser. You can still pick a floor and see its flats and prices here.</p>}
          <div ref={label} className="tour-label">{chosen && `Flat ${flat! + 1}, ${chosen.bhk} BHK`}</div>
        </div>
        {level === "floor" ? (
          <ul className="tour-legend" aria-label="Colours in the model">
            {types.map((b) => <li key={b}><i style={{ background: bhkColour(b) }} />{b} BHK</li>)}
            <li><i style={{ background: "#8c9a95" }} />Lifts and stairs</li>
            <li><i style={{ background: "var(--board)" }} />Selected flat</li>
          </ul>
        ) : (
          <p className="tour-hint">Drag to turn the model. Tap a floor to pick it.</p>
        )}
      </div>

      <div className="tour-panel">
        {p.towers > 1 && (
          <div>
            <span className="small muted">Tower</span>
            <div className="seg" role="group" aria-label="Tower">
              {Array.from({ length: p.towers }, (_, i) => (
                <button key={i} aria-label={`Tower ${i + 1}`} aria-pressed={tower === i} onClick={() => patch({ tower: i })}>{i + 1}</button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label className="small muted" htmlFor="tour-floor">Floor {floor} of {p.floors}</label>
          <div className="tour-floor">
            <button className="btn btn-quiet" aria-label="One floor down" disabled={floor === 1} onClick={() => toFloor(floor - 1)}>−</button>
            <input id="tour-floor" type="range" min={1} max={p.floors} value={floor} aria-valuetext={`Floor ${floor} of ${p.floors}`} onChange={(e) => toFloor(Number(e.target.value))} />
            <button className="btn btn-quiet" aria-label="One floor up" disabled={floor === p.floors} onClick={() => toFloor(floor + 1)}>+</button>
          </div>
        </div>

        <div>
          <h3>{place}</h3>
          <p className="small muted" style={{ margin: "0.3rem 0 0" }}>{plate.flats.length} flats on this floor: {mix}.</p>
        </div>

        {level === "building" ? (
          <button className="btn" onClick={() => patch({ level: "floor" })}>Look inside floor {floor}</button>
        ) : (
          <>
            <ul className="tour-flats">
              {plate.flats.map((f, i) => {
                const on = flat === i;
                const cost = priceOnFloor(p, f.config, floor);
                return (
                  <li key={i} className={on ? "is-on" : undefined}>
                    <button aria-expanded={on} onClick={() => patch({ flat: on ? null : i })}>
                      <i style={{ background: bhkColour(f.bhk) }} />
                      <span><b>Flat {i + 1}</b>, {f.bhk} BHK, {f.carpet} sq ft</span>
                      {!on && <b>{price(cost.price)}</b>}
                    </button>
                    {on && (
                      <div className="tour-flat">
                        <div className="board">{price(cost.price)}</div>
                        <p>
                          {f.bhk} BHK with {f.carpet} sq ft carpet area on floor {floor}. Floor rise: {rupees(cost.floorRise.amount)} ({cost.floorRise.note}).
                          This is before parking, stamp duty and GST.
                        </p>
                        <a href="#cost">See what you will actually pay</a>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {flat === null && <p className="small muted" style={{ margin: 0 }}>Pick a flat in the model or in this list to see how its price is made up.</p>}
          </>
        )}
      </div>
    </div>
  );
}
