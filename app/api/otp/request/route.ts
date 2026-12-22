import { randomInt } from "node:crypto";
import { tx } from "@/lib/db";
import { LIMITS, clientAddress, reserveSend } from "@/lib/limits";
import { getSender, hashCode, type Sender } from "@/lib/sms";
import { passedTurnstile } from "@/lib/turnstile";
import { otpRequestBody, readBody, refuseOtherOrigin } from "@/lib/validate";

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data: body, error } = await readBody(req, otpRequestBody);
  if (error) return error;
  const { phone } = body;

  let sender: Sender;
  try {
    sender = getSender();
  } catch (err) {
    console.error("Sign-in codes are not set up", err);
    return Response.json({ error: "Sign-in is not available right now." }, { status: 503 });
  }
  if (!(await passedTurnstile(body.turnstile))) {
    return Response.json({ error: "We could not check that you are a person. Try again." }, { status: 403 });
  }

  const code = String(randomInt(100000, 1000000));
  const refusal = await tx(async (q) => {
    const no = await reserveSend(q, phone, clientAddress(req));
    if (no) return no;
    // While the last code is still live its wrong tries carry over, so a resend does not buy more guesses.
    await q(
      `insert into otps (phone, code_hash, expires_at, attempts) values ($1, $2, now() + make_interval(mins => $3), 0)
       on conflict (phone) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at,
         attempts = case when otps.expires_at > now() and otps.locked_until is null then otps.attempts else 0 end,
         locked_until = null`,
      [phone, hashCode(phone, code), LIMITS.codeMinutes],
    );
    return null;
  });
  if (refusal) return Response.json({ error: refusal.error }, { status: refusal.status });

  try {
    // `demoCode` is in the reply only when the on-screen sender put it there.
    return Response.json({ ok: true, ...(await sender.send(phone, code)) });
  } catch (err) {
    console.error("Sign-in code was not sent", err);
    return Response.json({ error: "The code could not be sent. Try again in a minute." }, { status: 502 });
  }
}
