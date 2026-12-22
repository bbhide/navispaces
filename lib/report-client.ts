/** Sends a browser error to our own server. The message, the stack and the path only, never anything on the page. */

/** Enough to see what is wrong. A page stuck in a loop sends no more than this. */
const MAX_PER_PAGE = 5;
const seen = new Set<string>();

export function sendError(error: unknown): void {
  try {
    const e = error instanceof Error ? error : null;
    const message = (e ? `${e.name}: ${e.message}` : typeof error === "string" ? error : "Non-error thrown").slice(0, 500);
    // "Script error." is all a browser says about another site's script, and it cannot be acted on.
    if (message === "Script error." || seen.has(message) || seen.size >= MAX_PER_PAGE) return;
    seen.add(message);
    void fetch("/api/client-error", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, stack: e?.stack?.slice(0, 3000), path: location.pathname.slice(0, 300) }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Reporting must not break the page.
  }
}
