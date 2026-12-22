import { randomInt } from "node:crypto";
import { q } from "@/lib/db";
import { normalisePhone } from "@/lib/session";

export async function POST(req: Request) {
  const { phone: raw } = await req.json().catch(() => ({}));
  const phone = normalisePhone(raw);
  if (!phone) return Response.json({ error: "Enter a 10-digit Indian mobile number." }, { status: 400 });
  const code = String(randomInt(100000, 1000000));
  await q(
    `insert into otps (phone, code, expires_at, attempts) values ($1, $2, now() + interval '10 minutes', 0)
     on conflict (phone) do update set code = excluded.code, expires_at = excluded.expires_at, attempts = 0`,
    [phone, code],
  );
  // Prototype: no SMS sender is registered yet, so the code is returned and shown on screen.
  // In the build this line sends the code through the registered SMS template and returns nothing.
  return Response.json({ ok: true, demoCode: code });
}
