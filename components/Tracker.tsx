"use client";

import { useEffect } from "react";
import { track } from "@/lib/track";

/** Reading stops counting after this long with no sign of the buyer. */
const IDLE_MS = 60_000;
/** Sent in pieces, so closing the tab loses little. The server takes at most 60 in one. */
const CHUNK_SECONDS = 30;
/** Less than this is a glance, and is kept for the next piece. */
const LEAST_SECONDS = 5;

/** Counts seconds with the tab in front and the buyer active. */
export function readingTime(slug: string): () => void {
  let active = performance.now();
  let pending = 0;
  const alive = () => { active = performance.now(); };
  const send = (least: number) => {
    if (pending < least) return;
    track("dwell", slug, { seconds: pending });
    pending = 0;
  };
  const tick = setInterval(() => {
    if (document.visibilityState !== "visible" || performance.now() - active > IDLE_MS) return;
    pending += 1;
    send(CHUNK_SECONDS);
  }, 1000);
  const leaving = () => send(LEAST_SECONDS);
  const hidden = () => (document.visibilityState === "hidden" ? leaving() : alive());
  const signs = ["scroll", "pointermove", "pointerdown", "touchstart", "keydown"];
  for (const s of signs) window.addEventListener(s, alive, { passive: true });
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", leaving);
  return () => {
    clearInterval(tick);
    for (const s of signs) window.removeEventListener(s, alive);
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", leaving);
    leaving();
  };
}

/**
 * Sends each tool once per page visit, the first time it is used. A tool is whatever carries `data-tool`, so parts
 * drawn on the server need no script of their own. A finger that only scrolls past ends in pointercancel, not
 * pointerup, and does not count.
 */
export function toolUse(slug: string): () => void {
  const sent = new Set<string>();
  const use = (e: Event) => {
    const el = e.target instanceof Element ? e.target : null;
    // Passing the mouse over a page is not use, except on a point of the price chart, which then shows its figure.
    if (e.type === "pointerover" && !el?.matches(".chart-dot")) return;
    const tool = el?.closest<HTMLElement>("[data-tool]")?.dataset.tool;
    if (!tool || sent.has(tool)) return;
    sent.add(tool);
    track("tool", slug, { tool });
  };
  // Pointer for taps and drags, click for buttons worked from the keyboard, input for sliders and boxes.
  const kinds = ["pointerup", "click", "input", "pointerover"];
  for (const k of kinds) document.addEventListener(k, use, { passive: true, capture: true });
  return () => { for (const k of kinds) document.removeEventListener(k, use, { capture: true }); };
}

/** Records that a project was opened, again if it stays on screen for a minute, how long it is read and which tools are used. */
export function Tracker({ slug }: { slug: string }) {
  useEffect(() => {
    track("project_view", slug);
    const stopReading = readingTime(slug);
    const stopTools = toolUse(slug);
    let seen = 0;
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      seen += 5;
      if (seen >= 60) {
        track("long_view", slug);
        clearInterval(tick);
      }
    }, 5000);
    return () => {
      clearInterval(tick);
      stopReading();
      stopTools();
    };
  }, [slug]);
  return null;
}

export function TrackOnce({ type, slug, meta }: { type: string; slug?: string; meta?: Record<string, unknown> }) {
  const key = JSON.stringify(meta ?? null);
  useEffect(() => {
    track(type, slug, meta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, slug, key]);
  return null;
}
