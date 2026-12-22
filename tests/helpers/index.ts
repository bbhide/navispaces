/*
 * Test helpers.
 *
 * Database: every test file starts with its own empty, fully migrated, in-memory database. Nothing to set up:
 * import `q` or `tx` from "@/lib/db" and use it. Tests in one file share it; call `freshDb()` in `beforeEach` to
 * start each one empty. For the five sample leads, `await seed()` from "@/lib/db".
 *
 * With TEST_DATABASE_URL=postgres://... the same tests run on that server instead, each file in a database of its
 * own that is dropped afterwards. The user in the address must be allowed to create databases.
 *
 * Routes: `call` runs a route handler as Next would, with cookies() and headers() working. Cookies the handler
 * sets are kept and sent with the next `call`, like a browser, so a sign-in carries over:
 *
 *   import { beforeEach, expect, test } from "vitest";
 *   import { GET as me } from "@/app/api/me/route";
 *   import { POST as logout } from "@/app/api/logout/route";
 *   import { q } from "@/lib/db";
 *   import { createSession, setSessionCookie } from "@/lib/session";
 *   import { call, freshDb, resetCookies } from "../helpers";
 *
 *   beforeEach(async () => {
 *     await freshDb();
 *     resetCookies();
 *   });
 *
 *   test("signs out", async () => {
 *     await q("insert into leads (id, phone) values ('l1', '9000000001')");
 *     await call(async () => {
 *       // Any code that needs a request can run in an inline handler.
 *       await setSessionCookie(await createSession(q, "l1"));
 *       return new Response(null, { status: 204 });
 *     });
 *     expect((await call(me)).json.lead.phone).toBe("90xxxxxx01");
 *     expect((await call(logout, { method: "POST" })).status).toBe(200);
 *     expect((await call(me)).json.lead).toBeNull();
 *   });
 *
 * Other options: `cookies` (added to the browser's own and kept), `body` (an object is sent as JSON; a string or FormData as it is), `headers`, `url` with a
 * query string, and `params` for a [slug] route. Two people at once: `const ann = browser(), bob = browser()`,
 * then `ann.call(...)` and `bob.call(...)`, each with its own cookies.
 */
import { closeDb, q } from "@/lib/db";
import { browser } from "./next";
import { newDatabase } from "./postgres";

export { browser, type CallOptions, type CallResult } from "./next";

const shared = browser();
export const call = shared.call;
export const resetCookies = shared.resetCookies;

/** Throws away the current test database and starts an empty, migrated one. */
export async function freshDb(): Promise<void> {
  await closeDb();
  if (process.env.TEST_DB) await newDatabase();
  await q("select 1");
}
