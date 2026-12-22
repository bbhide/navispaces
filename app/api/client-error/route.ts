import { z } from "zod";
import { clientAddress } from "@/lib/limits";
import { reportError } from "@/lib/report";
import { refuseOtherOrigin } from "@/lib/validate";

// Errors from browsers. Nothing is stored: they are scrubbed, logged and perhaps posted to the alert webhook.

const MAX_BYTES = 8_000;
const PER_ADDRESS = 20;
/** Across everyone, so many addresses together cannot fill the log. */
const PER_WINDOW = 300;
const WINDOW_MS = 10 * 60_000;

const body = z.object({
  message: z.string().min(1).max(500),
  stack: z.string().max(3000).optional(),
  path: z.string().startsWith("/").max(300),
});

// Counted in memory, not in the database: a database fault is one of the things being reported.
let started = 0;
let total = 0;
const used = new Map<string, number>();

function allow(address: string): boolean {
  if (Date.now() - started >= WINDOW_MS) {
    started = Date.now();
    total = 0;
    used.clear();
  }
  const n = used.get(address) ?? 0;
  if (n >= PER_ADDRESS || total >= PER_WINDOW) return false;
  used.set(address, n + 1);
  total++;
  return true;
}

/** The body, or null as soon as it is too big, without reading the rest. */
async function readSmall(req: Request): Promise<string | null> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts).toString("utf8");
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
}

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  if (!allow(clientAddress(req))) return new Response(null, { status: 429 });
  const text = await readSmall(req);
  if (text === null) return new Response(null, { status: 413 });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success) return new Response(null, { status: 400 });
  const { message, stack, path } = parsed.data;
  await reportError({ name: "BrowserError", message, stack }, { source: "browser", route: path });
  return new Response(null, { status: 204 });
}
