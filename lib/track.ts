"use client";

/** Sends an event to Google Analytics, if its tag is on the page. Never pass a phone number. */
export function gaEvent(name: string, params: Record<string, unknown> = {}) {
  (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag?.("event", name, params);
}

/** Sends one activity event. Uses a beacon so it survives the page closing. */
export function track(type: string, slug?: string | null, meta?: Record<string, unknown>) {
  const body = JSON.stringify({ type, slug: slug ?? null, meta: meta ?? null });
  try {
    if (navigator.sendBeacon?.("/api/events", new Blob([body], { type: "application/json" }))) return;
  } catch {}
  fetch("/api/events", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(
    () => {},
  );
}
