import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { normalisePhone } from "./session";
import { isTool } from "./interest";
import { SITE } from "./site";

const PHONE_ERROR = "Enter a 10-digit Indian mobile number.";
const CODE_ERROR = "Enter the 6-digit code.";

const phone = z
  .string()
  .max(20)
  .transform((v, ctx) => {
    const p = normalisePhone(v);
    if (p) return p;
    ctx.addIssue({ code: "custom", message: PHONE_ERROR });
    return z.NEVER;
  });
const slug = z.string().max(200).nullish();

export const otpRequestBody = z.object({ phone, turnstile: z.string().max(2048).optional() });

export const otpVerifyBody = z.object({
  phone,
  code: z.string().trim().regex(/^\d{6}$/),
  consentContact: z.boolean().optional(),
  consentAlerts: z.boolean().optional(),
  reason: z.string().max(200).nullish(),
});

/** A box left out of the request is a box the buyer did not touch. */
export const consentBody = z.object({ contact: z.boolean().optional(), alerts: z.boolean().optional() });

export const callbackBody = z.object({ slug, channel: z.enum(["call", "whatsapp"]).default("call") });

/** Seconds of reading since the last piece. The page sends about 30 at a time. */
const readingPiece = z.object({ seconds: z.number().int().min(1).max(60) });

export const eventBody = z
  .object({
    type: z.enum(["project_view", "long_view", "dwell", "tool", "compare", "investor_view", "search"]),
    slug,
    meta: z.record(z.string(), z.unknown()).nullish(),
  })
  .refine((e) => e.type !== "dwell" || (e.slug && readingPiece.safeParse(e.meta).success))
  // The walkthroughs are not pages of a project in the catalogue.
  .refine((e) => e.type !== "tool" || (isTool(e.meta?.tool) && (e.slug || e.meta?.tool === "walkthrough")));

type Parsed<T> = { data: T; error?: undefined } | { data?: undefined; error: Response };

/** Reads a JSON body against a schema. On failure `error` is the response to return. */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<Parsed<z.output<S>>> {
  let raw: unknown;
  try {
    raw = JSON.parse(await req.text());
  } catch {
    return { error: Response.json({ error: "Body must be JSON." }, { status: 400 }) };
  }
  const result = schema.safeParse(raw);
  if (result.success) return { data: result.data };
  const field = result.error.issues[0]?.path[0];
  const error = field === "phone" ? PHONE_ERROR : field === "code" ? CODE_ERROR : "That request was not valid.";
  return { error: Response.json({ error }, { status: 400 }) };
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** True when the request carries JOB_KEY. Never true while the key is not set. */
export function hasJobKey(req: Request): boolean {
  const key = process.env.JOB_KEY;
  return Boolean(key) && timingSafeEqual(digest(req.headers.get("x-job-key") ?? ""), digest(key!));
}

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Every state-changing route calls this first and returns what it gives, if anything. Browsers send Origin with
 * each POST and a page cannot fake it, so another site cannot act with a signed-in buyer's cookie.
 */
export function refuseOtherOrigin(req: Request): Response | null {
  const origin = req.headers.get("origin");
  if (origin && origin === new URL(SITE.url).origin) return null;
  if (origin && process.env.NODE_ENV !== "production" && LOCAL.test(origin)) return null;
  return Response.json({ error: "This request did not come from our site." }, { status: 403 });
}
