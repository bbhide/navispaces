/**
 * Cloudflare Turnstile, checked before a code is sent. Off until TURNSTILE_SECRET is set; the page shows the
 * widget when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set at build time. Set both or neither. In production real SMS is
 * refused without the secret (lib/sms.ts).
 */
export async function passedTurnstile(token: string | undefined): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return true;
  if (!token) return false;
  // The same key on both tries, so that the second is not refused as a repeat of the first.
  const body = JSON.stringify({ secret, response: token, idempotency_key: crypto.randomUUID() });
  let problem = "";
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(5000),
      });
      const reply = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
      if (reply.success === true) return true;
      const codes = reply["error-codes"] ?? [];
      // These are about the visitor's answer. Anything else is ours to put right, so it is logged.
      if (codes.length && codes.every((c) => c === "invalid-input-response" || c === "timeout-or-duplicate")) return false;
      problem = `HTTP ${res.status} ${codes.join(", ")}`;
      if (res.status < 500 && !codes.includes("internal-error")) break;
    } catch (err) {
      problem = err instanceof Error ? err.message : "no answer";
    }
  }
  // Refuse rather than wave through: the check exists because each code costs money.
  console.error(`Turnstile could not check a visitor: ${problem}`);
  return false;
}
