"use client";

import { useEffect, useRef, useState } from "react";

export type PlanRoom = { id: string; boxes: [x: number, y: number, w: number, h: number][] };

const FACT_MS = 6000;
const GIVE_UP_MS = 45000;

type Phase = "fetching" | "building" | "ready";

/**
 * The furnished walkthrough is one large self-contained page. It is downloaded here first, so the wait can show real
 * progress and something worth reading, then handed to a frame. The loader lifts when the walkthrough says it is ready.
 */
export function FurnishedTour({ file, bytes, name, facts, plan, view }: {
  file: string;
  /** Size of the file, to turn bytes received into a share. */
  bytes: number;
  name: string;
  facts: string[];
  /** The flat's rooms in metres, to draw the plan that fills in as the download goes. */
  plan: PlanRoom[];
  view: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [got, setGot] = useState(0);
  const [phase, setPhase] = useState<Phase>("fetching");
  const [src, setSrc] = useState<string>();
  const [fact, setFact] = useState(0);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    let made: string | undefined;
    (async () => {
      let next = file;
      try {
        const res = await fetch(file, { signal: stop.signal });
        if (!res.ok || !res.body) throw new Error("no stream");
        const reader = res.body.getReader();
        const parts: BlobPart[] = [];
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value);
          n += value.length;
          setGot(Math.min(1, n / bytes));
        }
        made = next = URL.createObjectURL(new Blob(parts, { type: "text/html;charset=utf-8" }));
      } catch {
        // Fall back to letting the frame fetch the page itself. The loader then shows no percentage.
      }
      if (stop.signal.aborted) return;
      setGot(1);
      setSrc(next);
      setPhase("building");
    })();
    return () => { stop.abort(); if (made) URL.revokeObjectURL(made); };
  }, [file, bytes]);

  // The walkthrough sets window.walkthrough.ready when its first frame is drawn. If it cannot start it writes its own
  // message, so the loader gets out of the way for that too.
  useEffect(() => {
    if (phase !== "building") return;
    const began = Date.now();
    const timer = setInterval(() => {
      let over = Date.now() - began > GIVE_UP_MS;
      try {
        const inner = frame.current?.contentWindow as (Window & { walkthrough?: { ready?: boolean } }) | null | undefined;
        if (inner?.walkthrough?.ready || inner?.document.getElementById("load")?.textContent?.includes("WebGL")) over = true;
      } catch {
        over = true;
      }
      if (!over) return;
      clearInterval(timer);
      setPhase("ready");
      setTimeout(() => setGone(true), 500);
    }, 150);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === "ready" || facts.length < 2) return;
    const timer = setInterval(() => setFact((i) => (i + 1) % facts.length), FACT_MS);
    return () => clearInterval(timer);
  }, [phase, facts.length, fact]);

  const percent = Math.round(got * 100);
  // Rooms fill in with the download. The last one waits for the walkthrough itself.
  const lit = phase === "ready" ? plan.length : phase === "building" ? plan.length - 1 : Math.floor(got * (plan.length - 1));

  return (
    <div className="furnished-stage">
      {src && <iframe ref={frame} src={src} title={`${name} furnished walkthrough`} allow="fullscreen; accelerometer; gyroscope; magnetometer" inert={phase !== "ready"} />}
      {!gone && (
        <div className={phase === "ready" ? "tour-load is-done" : "tour-load"}>
          <div className="tour-load-in">
            <svg className="tour-load-plan" viewBox={view} aria-hidden="true">
              {plan.map((room, i) => (
                <g key={room.id} className={i < lit ? "is-lit" : i === lit ? "is-next" : undefined}>
                  {room.boxes.map(([x, y, w, h]) => <rect key={`${x} ${y}`} x={x} y={y} width={w} height={h} />)}
                </g>
              ))}
            </svg>
            <div className="tour-load-text">
              <h2>{name}</h2>
              <p className="tour-load-status">
                <span>{phase === "fetching" ? "Downloading the walkthrough" : "Drawing the rooms"}</span>
                {phase === "fetching" && got > 0 && <span>{percent}%</span>}
              </p>
              <div
                className="tour-load-bar" role="progressbar" aria-label="Loading the walkthrough"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={phase === "fetching" ? Math.round(got * 90) : phase === "building" ? 95 : 100}
              >
                <i style={{ width: `${phase === "fetching" ? got * 90 : phase === "building" ? 95 : 100}%` }} />
              </div>
              {facts.length > 0 && (
                <div className="tour-load-fact">
                  <p key={fact}>{facts[fact]}</p>
                  {facts.length > 1 && (
                    <button type="button" onClick={() => setFact((i) => (i + 1) % facts.length)}>
                      Next fact <span>{fact + 1} of {facts.length}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
