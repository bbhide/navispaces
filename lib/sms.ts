import { createHmac, timingSafeEqual } from "node:crypto";
import { tx } from "./db";
import { normalisePhone } from "./session";

/**
 * Sign-in codes: how they are hashed and how they reach the buyer.
 *
 * SMS_SENDER=msg91   real SMS. Needs MSG91_AUTH_KEY and MSG91_TEMPLATE_ID, and in production TURNSTILE_SECRET.
 * SMS_SENDER=screen  the code is shown on the page (the default, for development). In production it needs
 *                    ALLOW_SCREEN_OTP=1 and works only for the numbers in SCREEN_OTP_NUMBERS.
 */
export interface Sender {
  /** False when this sender may not be used for this number. Asked before a code is made. */
  serves(phone: string): boolean;
  /** Delivers the code. `sendId` is its row in otp_sends. `demoCode` is present only when the page itself must show it. */
  send(phone: string, code: string, sendId: number): Promise<{ demoCode?: string }>;
}

/** What a buyer is told when no code went out, whatever the reason. */
export const NOT_SENT = "The code could not be sent. Try again in a minute.";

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
  // Whoever asks gets the code, so anyone can sign in as a number this serves. It exists in production only for
  // the demo, until the SMS template is approved, and only for the team's own numbers. Remove both settings on
  // the day MSG91 goes live.
  if (production() && process.env.ALLOW_SCREEN_OTP !== "1") {
    throw new Error("The on-screen code sender is not allowed in production. Set SMS_SENDER=msg91.");
  }
  const listed = new Set((process.env.SCREEN_OTP_NUMBERS ?? "").split(",").map(normalisePhone));
  return {
    serves: (phone) => !production() || listed.has(phone),
    send: async (_phone, code) => ({ demoCode: code }),
  };
}

/** `refused` is true when no message can have gone out, false when nobody can say. */
export class NotSent extends Error {
  // Spelled out, because scripts/try-service.mjs loads this file with Node, which cannot read the shorter form.
  readonly refused: boolean;
  constructor(message: string, refused: boolean) {
    super(message);
    this.refused = refused;
  }
}

const NO_CONNECTION = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EAI_FAIL", "ERR_INVALID_URL", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
/** The other side's certificate was not accepted, so nothing was said to it. */
const BAD_CERTIFICATE = /^(CERT_|ERR_TLS_CERT_|UNABLE_TO_|SELF_SIGNED_CERT|DEPTH_ZERO_SELF_SIGNED_CERT|ERR_SSL_WRONG_VERSION_NUMBER$)/;
/** Whether a failed fetch() never reached the other side. A time-out or a dropped connection may have. */
export function neverReached(e: unknown): boolean {
  const code = String(((e as Error)?.cause as { code?: unknown } | undefined)?.code);
  return NO_CONNECTION.has(code) || BAD_CERTIFICATE.test(code);
}

const MSG91_URL = "https://control.msg91.com/api/v5/flow";

/**
 * One SMS through MSG91's Flow API (docs.msg91.com/sms/send-sms, read December 2026). Checked against a local
 * stand-in only: we have no account yet. Never repeated here, because a second try could be a second SMS.
 *
 * MSG91_TEMPLATE_ID is MSG91's own id for the template, not the DLT one, which is entered on the template in their
 * panel. The template must name its variable OTP, in capitals. The Flow API is used rather than their OTP API
 * because that one takes the number and the code in the address, where they would land in logs.
 *
 * MSG91 answers most mistakes with HTTP 200 and {"type":"error"}. Some, such as a low balance, can come after a
 * "success" and show only in its panel. realTimeResponse asks for those in the answer; by its own documentation
 * that works from the second message on.
 */
export async function sendMsg91(phone: string, code: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(MSG91_URL, {
      method: "POST",
      headers: { authkey: process.env.MSG91_AUTH_KEY!, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        template_id: process.env.MSG91_TEMPLATE_ID,
        short_url: "0",
        realTimeResponse: "1",
        recipients: [{ mobiles: `91${phone}`, OTP: code }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    const refused = neverReached(e);
    throw new NotSent(refused ? "MSG91 could not be reached" : "MSG91 did not answer, so the message may have gone", refused);
  }
  const reply = (await res.json().catch(() => null)) as { type?: unknown; code?: unknown } | null;
  if (res.ok && reply?.type === "success") return;
  // Their message text is left out: it can repeat the number. The code is explained in DEPLOYMENT.md.
  const reason = /^\d{1,4}$/.test(String(reply?.code)) ? `, code ${reply!.code}` : "";
  const refused = reply?.type === "error" || (res.status >= 400 && res.status < 500);
  throw new NotSent(`MSG91 ${refused ? "refused the message" : "gave an answer we cannot read"} (HTTP ${res.status}${reason})`, refused);
}

/**
 * When a code certainly did not go: drops it, and marks its send as refused, which gives the number its allowance back.
 * The row stays, so that asking again and again during a fault still meets the limits per address (lib/limits.ts).
 */
async function forget(phone: string, code: string, sendId: number): Promise<void> {
  await tx(async (q) => {
    await q("delete from otp_codes where phone_hash = $1 and code_hash = $2", [keyedHash("phone", phone), hashCode(phone, code)]);
    await q("update otp_sends set refused_at = now() where id = $1", [sendId]);
  });
}

function msg91Sender(): Sender {
  if (!process.env.MSG91_AUTH_KEY || !process.env.MSG91_TEMPLATE_ID) throw new Error("MSG91_AUTH_KEY and MSG91_TEMPLATE_ID must both be set");
  // Every message costs money and reaches a stranger's phone, so the check for people is not optional here.
  if (production() && !process.env.TURNSTILE_SECRET) {
    throw new Error("TURNSTILE_SECRET is not set. SMS_SENDER=msg91 does not send without it in production.");
  }
  return {
    serves: () => true,
    async send(phone, code, sendId) {
      try {
        await sendMsg91(phone, code);
      } catch (e) {
        // When it may have gone, the code must stay good and the message must count.
        if (e instanceof NotSent && e.refused) {
          await forget(phone, code, sendId).catch((err) => console.error("An unsent code could not be cleared", err instanceof Error ? err.message : ""));
        }
        throw e;
      }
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
