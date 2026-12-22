/**
 * Cloudflare Turnstile, checked before a code is sent. Off until TURNSTILE_SECRET is set; the page shows the
 * widget when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set at build time. Set both or neither. In production real SMS is
 * refused without the secret (lib/sms.ts).
 */
export async function passedTurnstile(token: string | undefined): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return true;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch (err) {
    // Refuse rather than wave through: the check exists because each code costs money.
    console.error("Turnstile could not be reached", err);
    return false;
  }
}
