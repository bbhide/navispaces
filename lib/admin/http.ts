import { z } from "zod";
import { requireStaff, type Role, type Staff } from "@/lib/staff";
import { refuseOtherOrigin } from "@/lib/validate";

/** Something staff can put right. The message is shown to them as it is. */
export class Refusal extends Error {
  // Written out in full: Node, which runs some scripts over these files, does not take the short form.
  readonly status: number;
  readonly reasons: string[];
  readonly extra: object;

  /** `extra` goes into the answer as it is, for a form that can do more than show the message. */
  constructor(message: string, status = 400, reasons: string[] = [], extra: object = {}) {
    super(message);
    this.status = status;
    this.reasons = reasons;
    this.extra = extra;
  }
}

const NO_STORE = { "cache-control": "no-store" };

interface Call { req: Request; staff: Staff; params: Record<string, string> }

/**
 * A route handler for staff of this role: checks who is asking, then answers with what `run` returns as JSON.
 * A thrown Refusal becomes its message; two people saving the same new address at once becomes a 409.
 */
export function adminRoute(role: Role, run: (c: Call) => Promise<Response | object | void>) {
  // The context differs from route to route, and Next checks it against the folder name.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (req: Request, ctx: { params: Promise<any> }): Promise<Response> => {
    if (req.method !== "GET") {
      const refused = refuseOtherOrigin(req);
      if (refused) return refused;
    }
    const staff = await requireStaff(role);
    if (staff instanceof Response) return staff;
    try {
      const out = await run({ req, staff, params: await ctx.params });
      return out instanceof Response ? out : Response.json(out ?? { ok: true }, { headers: NO_STORE });
    } catch (e) {
      if (e instanceof Refusal)
        return Response.json({ error: e.message, reasons: e.reasons, ...e.extra }, { status: e.status, headers: NO_STORE });
      if ((e as { code?: unknown })?.code === "23505")
        return Response.json({ error: "Someone else has just saved the same thing. Reload the page and look again." }, { status: 409, headers: NO_STORE });
      throw e;
    }
  };
}

/** Checks a value against a schema. The first thing wrong is the message staff see. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new Refusal(r.error.issues[0]?.message ?? "That was not valid.");
}

/** Reads a body no longer than `max` bytes, whatever its headers claim. */
async function readBytes(req: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooBig = () => new Refusal(`That is too large. The limit is about ${max >= 1048576 ? `${Math.floor(max / 1048576)} MB` : `${Math.floor(max / 1024)} KB`}.`, 413);
  if (Number(req.headers.get("content-length")) > max) throw tooBig();
  const parts: Uint8Array[] = [];
  let size = 0;
  if (req.body)
    for await (const part of req.body as unknown as AsyncIterable<Uint8Array>) {
      if ((size += part.length) > max) throw tooBig();
      parts.push(part);
    }
  return new Uint8Array(Buffer.concat(parts));
}

export async function readJson<S extends z.ZodType>(req: Request, schema: S, max = 256 * 1024): Promise<z.output<S>> {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(await readBytes(req, max)));
  } catch (e) {
    if (e instanceof Refusal) throw e;
    throw new Refusal("Body must be JSON.");
  }
  return parse(schema, value);
}

/** A form with one file in the field `file`, and its other fields as text. */
export async function readUpload(req: Request, maxFile: number): Promise<{ name: string; bytes: Buffer; fields: Record<string, string> }> {
  const bytes = await readBytes(req, maxFile + 64 * 1024); // room for the other fields
  let form: FormData;
  try {
    form = await new Response(bytes, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch {
    throw new Refusal("Send the file as a form.");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new Refusal("Choose a file first.");
  if (file.size > maxFile) throw new Refusal(`That file is too large. The limit is ${Math.round(maxFile / 1048576)} MB.`, 413);
  const fields: Record<string, string> = {};
  for (const [k, v] of form) if (typeof v === "string") fields[k] = v;
  return { name: file.name, bytes: Buffer.from(await file.arrayBuffer()), fields };
}
