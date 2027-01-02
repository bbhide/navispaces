// Adds or removes staff from the command line. Needed for the first admin, before anyone can sign in.
//
//   node --experimental-strip-types scripts/staff.mjs add asha@example.com "Asha Rao" admin
//   node --experimental-strip-types scripts/staff.mjs off asha@example.com
//   node --experimental-strip-types scripts/staff.mjs link asha@example.com   a one-time link to choose a password
//   node --experimental-strip-types scripts/staff.mjs list
//
// "add" prints such a link too. Send it only to that person: whoever opens it first chooses the password.
//
// Uses the Postgres at DATABASE_URL, or the embedded database in DATA_DIR. Stop the app first in the embedded case:
// only one process can hold those files. The same thing in SQL:
//
//   insert into staff (email, name, role) values ('asha@example.com', 'Asha Rao', 'admin');
import path from "node:path";
import { mkdirSync } from "node:fs";
import { connection, migrate } from "../lib/migrate.ts";
import { hashToken, LINK_HOURS, newToken } from "../lib/password.ts";
import { requireDatabase } from "./require-database.mjs";

const ROLES = ["admin", "sales", "data"];

async function open() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const client = new pg.Client(connection(process.env.DATABASE_URL));
    await client.connect();
    return { query: (sql, params) => client.query(sql, params), close: () => client.end() };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.DATA_DIR || path.join(process.cwd(), ".data");
  mkdirSync(dir, { recursive: true });
  const lite = new PGlite(path.join(dir, "pg"));
  await migrate(lite);
  return { query: (sql, params) => lite.query(sql, params), close: () => lite.close() };
}

const [command, rawEmail = "", name = "", role = ""] = process.argv.slice(2);
const email = rawEmail.trim().toLowerCase();
const usage =
  command === "add" ? !email.includes("@") || !name || !ROLES.includes(role) : command === "off" || command === "link" ? !email : command !== "list";
if (usage) {
  console.error('Usage: staff.mjs add <email> "<name>" <admin|sales|data>, staff.mjs off <email>, staff.mjs link <email>, or staff.mjs list');
  process.exit(1);
}

requireDatabase();
const db = await open();
try {
  const log = (action, detail) =>
    db.query("insert into audit (who, action, target, detail) values ('scripts/staff.mjs', $1, $2, $3)", [action, `staff:${email}`, JSON.stringify(detail)]);
  // As makeLink in lib/staff-auth.ts, which needs Next and cannot be loaded here.
  const link = async () => {
    const token = newToken();
    const { rows } = await db.query(
      `insert into staff_password_links (staff_id, token, expires_at)
       select id, $2, now() + make_interval(hours => $3) from staff where email = $1 and active
       on conflict (staff_id) do update set token = excluded.token, expires_at = excluded.expires_at returning staff_id`,
      [email, hashToken(token), LINK_HOURS],
    );
    if (!rows.length) return console.log(`${email} is not on the staff list, or is switched off.`);
    await log("staff_password_link", {});
    console.log(`To choose a password, within ${LINK_HOURS} hours and once:\n${process.env.SITE_URL || "https://navispaces.com"}/desk/password#${token}`);
  };
  if (command === "add") {
    await db.query(
      `insert into staff (email, name, role) values ($1, $2, $3)
       on conflict (email) do update set name = excluded.name, role = excluded.role, active = true`,
      [email, name, role],
    );
    await log("staff_add", { role });
    console.log(`${email} is on the staff list as ${role}.`);
    await link();
  } else if (command === "link") {
    await link();
  } else if (command === "off") {
    const { rows } = await db.query("update staff set active = false where email = $1 returning id", [email]);
    if (rows.length) {
      await db.query("delete from staff_sessions where staff_id = $1", [rows[0].id]);
      await db.query("delete from staff_password_links where staff_id = $1", [rows[0].id]);
      await log("staff_off", {});
    }
    console.log(rows.length ? `${email} can no longer open the desk or the admin panel.` : `${email} is not on the staff list.`);
  } else {
    const { rows } = await db.query("select email, name, role, active from staff order by email");
    for (const r of rows) console.log(`${r.email}\t${r.name}\t${r.role}${r.active ? "" : "\t(off)"}`);
    if (!rows.length) console.log("Nobody is on the staff list yet.");
  }
} finally {
  await db.close();
}
