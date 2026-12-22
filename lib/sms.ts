import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Sign-in codes: how they are hashed and how they reach the buyer.
 *
 * SMS_SENDER=msg91   real SMS. Needs MSG91_AUTH_KEY and MSG91_TEMPLATE_ID.
 * SMS_SENDER=screen  the code is shown on the page (the default, for development).
 */
export interface Sender {
  /** Delivers the code. `demoCode` is present only when the page itself must show it. */
  send(phone: string, code: string): Promise<{ demoCode?: string }>;
}

const production = () => process.env.NODE_ENV === "production";

/** The key behind every hash here. Production has no default: a known key would make the hashes reversible. */
function otpKey(): string {
  const key = process.env.OTP_KEY;
  if (key) return key;
  if (production()) throw new Error("OTP_KEY is not set");
  return "navispaces-development-only";
}

/** A keyed hash. `use` keeps the same value from hashing alike in two places. */
export function keyedHash(use: string, value: string): string {
  return createHmac("sha256", otpKey()).update(`${use}:${value}`).digest("hex");
}

/** Tied to the number, so a hash copied to another row is worthless. */
export function hashCode(phone: string, code: string): string {
  return keyedHash("code", `${phone}:${code}`);
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function screenSender(): Sender {
  // Anyone could sign in as anyone. ALLOW_SCREEN_OTP exists only for the demo site, until the SMS template
  // is approved; remove it there on the day MSG91 goes live.
  if (production() && process.env.ALLOW_SCREEN_OTP !== "1") {
    throw new Error("The on-screen code sender is not allowed in production. Set SMS_SENDER=msg91.");
  }
  return { send: async (_phone, code) => ({ demoCode: code }) };
}

/**
 * Not yet tested against MSG91: written from their public Flow API, before our account and DLT template exist.
 * The template must name its variable OTP. The Flow API is used rather than their OTP API because it takes the
 * number in the body; the OTP API takes it in the address, where it would land in logs.
 */
function msg91Sender(): Sender {
  const authkey = process.env.MSG91_AUTH_KEY;
  const template = process.env.MSG91_TEMPLATE_ID;
  if (!authkey || !template) throw new Error("MSG91_AUTH_KEY and MSG91_TEMPLATE_ID must both be set");
  return {
    async send(phone, code) {
      const res = await fetch("https://control.msg91.com/api/v5/flow", {
        method: "POST",
        headers: { authkey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ template_id: template, short_url: "0", recipients: [{ mobiles: `91${phone}`, OTP: code }] }),
        signal: AbortSignal.timeout(10_000),
      });
      const reply = (await res.json().catch(() => null)) as { type?: string } | null;
      // Their message text is left out: it can repeat the number.
      if (!res.ok || reply?.type !== "success") throw new Error(`MSG91 refused the message (HTTP ${res.status})`);
      return {};
    },
  };
}

/** Throws when the chosen sender may not be used here or is not set up. */
export function getSender(): Sender {
  const name = process.env.SMS_SENDER || "screen";
  if (name === "msg91") return msg91Sender();
  if (name === "screen") return screenSender();
  throw new Error(`Unknown SMS_SENDER "${name}"`);
}
