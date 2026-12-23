import { randomUUID } from "node:crypto";
import { q, tx, type Query as Q } from "@/lib/db";
import { LIMITS, lockedMessage } from "@/lib/limits";
import {
  changeConsent,
  createSession,
  forgetChallenge,
  insertEvent,
  knownChallenge,
  knownVisitor,
  maskPhone,
  newVisitor,
  privateJson,
  rescore,
  setSessionCookie,
  visitorId,
} from "@/lib/session";
import { NOT_SENT, hashCode, keyedHash, sameHash } from "@/lib/sms";
import { otpVerifyBody, readBody, refuseOtherOrigin } from "@/lib/validate";

const NO_CODE = "Ask for a code on this device first.";

/**
 * Counts the try and checks it. Returns why it failed, or null. Only the browser that asked for a code has one to
 * try: anyone else finds no row, so a stranger's guesses count against nobody.
 */
async function refuseCode(q: Q, phone: string, code: string, challenge: string | null): Promise<{ status: number; error: string } | null> {
  if (!challenge) return { status: 400, error: NO_CODE };
  const key = [keyedHash("phone", phone), keyedHash("challenge", challenge)];
  // The try is counted by the same statement that decides it is allowed, so guesses sent together cannot
  // share one count. The fifth try starts the lock; if it is right, the row is deleted and the lock with it.
  const [row] = await q<{ code_hash: string; attempts: number }>(
    `update otp_codes set attempts = attempts + 1,
       locked_until = case when attempts + 1 >= $3 then now() + make_interval(mins => $4) end
     where phone_hash = $1 and challenge_hash = $2 and attempts < $3 and expires_at > now() and locked_until is null
     returning code_hash, attempts`,
    [...key, LIMITS.tries, LIMITS.lockMinutes],
  );
  if (row) {
    if (sameHash(row.code_hash, hashCode(phone, code))) {
      await q("delete from otp_codes where phone_hash = $1", [key[0]]);
      return null;
    }
    if (row.attempts >= LIMITS.tries) return { status: 429, error: lockedMessage(LIMITS.lockMinutes) };
    return { status: 400, error: "That code does not match. Check it and try again." };
  }
  const [otp] = await q<{ minutes: number | null }>(
    `select case when locked_until > now() then ceil(extract(epoch from locked_until - now()) / 60)::int end as minutes
     from otp_codes where phone_hash = $1 and challenge_hash = $2`,
    key,
  );
  if (!otp) return { status: 400, error: NO_CODE };
  if (otp.minutes) return { status: 429, error: lockedMessage(otp.minutes) };
  return { status: 400, error: "That code has expired. Request a new one." };
}

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data: body, error } = await readBody(req, otpVerifyBody);
  if (error) return error;
  const { phone, code } = body;
  const challenge = await knownChallenge();

  // A browser already joined to someone else's number gets a new id, so two people's activity never mixes.
  const known = await knownVisitor();
  const [seen] = known
    ? await q<{ phone: string }>("select l.phone from visitors v join leads l on l.id = v.lead_id where v.id = $1", [known])
    : [];

  const result = await tx(async (q) => {
    // A wrong code returns rather than throws, so that the counted try is kept.
    const failed = await refuseCode(q, phone, code, challenge);
    if (failed) return { failed };

    // In production nobody joins an invented lead, which is deleted with the sample. /api/otp/request refuses first.
    const [lead] = await q<{ id: string }>(
      `insert into leads (id, phone) values ($1, $2)
       on conflict (phone) do update set phone = excluded.phone where not ($3::boolean and leads.is_sample) returning id`,
      [randomUUID(), phone, process.env.NODE_ENV === "production"],
    );
    if (!lead) return { failed: { status: 502, error: NOT_SENT } };
    const { id } = lead;
    // Someone signing in again sees empty boxes, because we cannot show their choices before the code is
    // checked. So a ticked box is a yes, and an empty one says nothing about what they agreed to before.
    const consent = await changeConsent(q, id, {
      contact: body.consentContact || undefined,
      alerts: body.consentAlerts || undefined,
    });
    if (body.consentContact) await q("update leads set last_enquiry_at = now() where id = $1", [id]);

    const visitor = seen && seen.phone !== phone ? await newVisitor() : await visitorId();
    await insertEvent(q, visitor, "login", null, { reason: body.reason?.slice(0, 60) || null }, id);
    return { id, consent, token: await createSession(q, id) };
  });
  if (result.failed) return Response.json({ error: result.failed.error }, { status: result.failed.status });

  await setSessionCookie(result.token);
  await forgetChallenge();
  await rescore(result.id);
  return privateJson({
    ok: true,
    lead: { phone: maskPhone(phone), consentContact: result.consent.contact, consentAlerts: result.consent.alerts },
  });
}
