import { randomBytes, randomInt } from "node:crypto";
import { q, tx } from "@/lib/db";
import { LIMITS, clientAddress, reserveSend } from "@/lib/limits";
import { knownChallenge, setChallenge } from "@/lib/session";
import { NOT_SENT, NotSent, getSender, hashCode, keyedHash, type Sender } from "@/lib/sms";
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

  if (!sender.serves(phone)) return Response.json({ error: "Sign-in by SMS is not switched on yet." }, { status: 503 });

  // An invented lead's row goes when the sample is removed, so a real person must never be signed in to it.
  if (process.env.NODE_ENV === "production" && (await q("select 1 from leads where phone = $1 and is_sample", [phone])).length) {
    return Response.json({ error: NOT_SENT }, { status: 502 });
  }

  const challenge = (await knownChallenge()) ?? randomBytes(32).toString("base64url");
  const challengeHash = keyedHash("challenge", challenge);
  const code = String(randomInt(100000, 1000000));
  const reserved = await tx(async (q) => {
    const place = await reserveSend(q, phone, clientAddress(req), challengeHash);
    if ("error" in place) return place;
    // Long past the end of any lock.
    await q("delete from otp_codes where expires_at < now() - interval '1 hour'");
    // While the last code is still live its wrong tries carry over, so a resend does not buy more guesses.
    await q(
      `insert into otp_codes (phone_hash, challenge_hash, code_hash, expires_at)
       values ($1, $2, $3, now() + make_interval(mins => $4))
       on conflict (phone_hash, challenge_hash) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at,
         attempts = case when otp_codes.expires_at > now() and otp_codes.locked_until is null then otp_codes.attempts else 0 end,
         locked_until = null`,
      [keyedHash("phone", phone), challengeHash, hashCode(phone, code), LIMITS.codeMinutes],
    );
    return place;
  });
  if ("error" in reserved) return Response.json({ error: reserved.error }, { status: reserved.status });

  await setChallenge(challenge);
  try {
    // `demoCode` is in the reply only when the on-screen sender put it there.
    return Response.json({ ok: true, ...(await sender.send(phone, code, reserved.id)) });
  } catch (err) {
    console.error("Sign-in code was not sent", err);
    // Nobody can say whether it went (a time-out, an unreadable answer). The code is still good and the send has
    // counted, so open the code box: a message that arrives late can then be typed in.
    if (err instanceof NotSent && !err.refused) return Response.json({ ok: true });
    return Response.json({ error: NOT_SENT }, { status: 502 });
  }
}
