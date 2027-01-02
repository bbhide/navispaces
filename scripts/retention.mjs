// Deletes what we said we would not keep. Run nightly with `npm run retention`.
// Uses DATABASE_URL, or else the embedded database in DATA_DIR (default .data); stop the app first for that one.
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { connection, migrate } from "../lib/migrate.ts";
import { requireDatabase } from "./require-database.mjs";

/**
 * Must run in one transaction. `q` is lib/db's: (sql, params) => rows.
 * @param {(sql: string, params?: unknown[]) => Promise<any[]>} q
 */
export async function purge(q) {
  const count = async (sql, params) => (await q(`with gone as (${sql} returning 1) select count(*)::int as n from gone`, params))[0].n;
  const done = {};

  done.sessions = await count("delete from sessions where expires_at <= now()");
  done.codes = await count("delete from otps where expires_at <= now() and (locked_until is null or locked_until <= now())");
  // The codes in use since migration 0070. An hour is long past the end of any lock.
  done.browserCodes = await count("delete from otp_codes where expires_at < now() - interval '1 hour'");
  // The sending limits look back 24 hours.
  done.sendRecords = await count("delete from otp_sends where created_at < now() - interval '2 days'");

  // Staff sign-in (lib/staff-auth.ts) looks back 15 minutes.
  done.staffSessions = await count("delete from staff_sessions where expires_at <= now()");
  done.staffLinks = await count("delete from staff_password_links where expires_at <= now()");
  done.staffTries = await count("delete from staff_tries where created_at < now() - interval '2 days'");

  // Daily counts against a hashed network address. lib/limits.ts also clears these; this covers a quiet site.
  done.addressCounts = await count("delete from address_use where day < (now() at time zone 'utc')::date - 2");

  done.anonymousEvents = await count(
    `delete from events e using visitors v
     where v.id = e.visitor_id and v.lead_id is null and e.created_at < now() - interval '90 days'`,
  );
  done.anonymousVisitors = await count(
    `delete from visitors v where v.lead_id is null and v.first_seen < now() - interval '90 days'
       and not exists (select 1 from events e where e.visitor_id = v.id)`,
  );

  // Idle: for 24 months the buyer has done nothing here and sales have written nothing about them.
  const idle = await q(
    `select l.id, l.phone from leads l
     where greatest(l.created_at, l.last_enquiry_at, l.consent_contact_at, l.consent_alerts_at) < now() - interval '24 months'
       and not exists (select 1 from sessions s where s.lead_id = l.id)
       and not exists (select 1 from lead_notes n where n.lead_id = l.id and n.created_at >= now() - interval '24 months')
       and not exists (select 1 from events e join visitors v on v.id = e.visitor_id
                       where v.lead_id = l.id and e.created_at >= now() - interval '24 months')`,
  );
  const ids = idle.map((l) => l.id);
  // The consent log only loses its link when a lead goes, so it is deleted by name. Events go with the visitor;
  // notes and callback requests go with the lead.
  await q("delete from consent_log where lead_id = any($1::text[])", [ids]);
  await q("delete from visitors where lead_id = any($1::text[])", [ids]);
  await q("delete from otps where phone = any($1::text[])", [idle.map((l) => l.phone)]);
  done.idleLeads = await count("delete from leads where id = any($1::text[])", [ids]);
  return done;
}

async function main() {
  requireDatabase();
  const url = process.env.DATABASE_URL;
  if (url) {
    const client = new pg.Client(connection(url));
    await client.connect();
    try {
      await client.query("begin");
      const done = await purge(async (sql, params) => (await client.query(sql, params)).rows);
      await client.query("commit");
      return done;
    } finally {
      await client.end(); // closing without a commit undoes everything
    }
  }
  const dir = path.join(process.env.DATA_DIR || path.join(process.cwd(), ".data"), "pg");
  if (!existsSync(dir)) throw new Error(`No database at ${dir}, and DATABASE_URL is not set.`);
  const lite = new PGlite(dir);
  try {
    await migrate(lite);
    return await lite.transaction((t) => purge(async (sql, params) => (await t.query(sql, params)).rows));
  } finally {
    await lite.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    for (const [what, n] of Object.entries(await main())) console.log(`${what}: ${n} deleted`);
  } catch (e) {
    console.error("Retention failed, nothing was deleted:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
