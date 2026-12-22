import { q } from "./db";
import type { Staff } from "./staff";

/**
 * Records what a staff member did. Pass the `q` of a `tx()` as `run` so the change and its record are saved together.
 * Targets are ids such as `lead:<id>`. Never put a phone number in `detail`: these rows are never deleted.
 */
export async function audit(
  staff: Pick<Staff, "email">,
  action: string,
  target: string | null = null,
  detail: Record<string, unknown> | null = null,
  run: typeof q = q,
): Promise<void> {
  await run("insert into audit (who, action, target, detail) values ($1, $2, $3, $4)", [
    staff.email,
    action,
    target,
    detail ? JSON.stringify(detail) : null,
  ]);
}

/** Records that someone looked at something, once an hour at most, because open pages keep refreshing. */
export async function auditView(staff: Pick<Staff, "email">, action: string, target: string | null = null): Promise<void> {
  await q(
    `insert into audit (who, action, target)
     select $1::text, $2::text, $3::text
     where not exists (select 1 from audit where who = $1::text and action = $2::text
       and target is not distinct from $3::text and at > now() - interval '1 hour')`,
    [staff.email, action, target],
  );
}
