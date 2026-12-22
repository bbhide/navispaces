import { vi } from "vitest";
import { GET as pins } from "@/app/api/pins/route";
import { adminProjects } from "@/lib/catalog";
import { q } from "@/lib/db";
import { unpackPins } from "@/lib/pins";
import { call, type CallOptions } from "../helpers";

export async function signIn(role: "admin" | "sales" | "data", email = `${role}@example.com`): Promise<number> {
  const [row] = await q<{ id: number }>(
    "insert into staff (email, name, role) values ($1, $2, $3) on conflict (email) do update set role = excluded.role returning id", [email, `Test ${role}`, role]);
  vi.stubEnv("STAFF_DEV_EMAIL", email);
  return row.id;
}

/** A request from our own pages. */
export const send = (handler: Parameters<typeof call>[0], o: CallOptions = {}) =>
  call(handler, { method: "POST", ...o, headers: { origin: "http://localhost:3000", ...o.headers } });

/** Fills the catalogue with the sample projects and returns the slug of one. */
export async function sample(): Promise<string> {
  await adminProjects({ limit: 1 });
  return "karnala-heights-panvel";
}

export const publicSlugs = async (): Promise<string[]> => unpackPins((await call(pins)).json).map((p) => p.slug);

export const projectId = async (slug: string) => (await q<{ id: number }>("select id from projects where slug = $1", [slug]))[0].id;

/** Everything in the tables only the import may write, as text, to compare before and after. */
export async function importOwned(): Promise<string> {
  const out: Record<string, unknown> = {};
  for (const t of ["project_register", "phase_register", "register_configurations", "registered_prices"])
    out[t] = await q(`select * from ${t} order by 1, 2`);
  return JSON.stringify(out);
}

/** A picture's first bytes: enough for a PNG header that says 4 by 3. */
export function png(): Buffer {
  const b = Buffer.alloc(40);
  b.write("\x89PNG\r\n\x1a\n", 0, "latin1");
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(4, 16);
  b.writeUInt32BE(3, 20);
  return b;
}

export function upload(bytes: Buffer | string, name: string, fields: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], name));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
}
