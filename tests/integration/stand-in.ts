import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { vi } from "vitest";

/** What the code under test really put on the wire. */
export interface Seen {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}
export type Answer = { status?: number; json?: unknown; text?: string } | "hang" | "drop";

/**
 * A local HTTP server in place of a provider. fetch() calls to `origin` are sent to it, over a real connection.
 * `reply` answers as the provider's documentation says; "hang" never answers, "drop" cuts the connection.
 */
export async function standIn(origin: string, reply: (r: Seen) => Answer) {
  const seen: Seen[] = [];
  const s = { seen, reply, port: 0, close: async () => {} };
  const waiting = new Set<ServerResponse>();
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {}
    const r = { method: req.method!, path: req.url!, headers: req.headers, body };
    seen.push(r);
    const a = s.reply(r);
    if (a === "hang") return void waiting.add(res);
    if (a === "drop") return void req.socket.destroy();
    res.writeHead(a.status ?? 200, { "content-type": a.text === undefined ? "application/json" : "text/html" });
    res.end(a.text ?? JSON.stringify(a.json));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  s.port = (server.address() as AddressInfo).port;
  s.close = async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise((done) => server.close(done));
  };
  vi.stubGlobal("fetch", redirect(origin, () => s.port));
  return s;
}

const real = globalThis.fetch;
function redirect(origin: string, port: () => number): typeof fetch {
  return (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(`${origin}/`)) throw new Error(`A test tried to reach ${new URL(url).origin}`);
    const here = url.replace(origin, `http://127.0.0.1:${port()}`);
    // aws4fetch passes a finished Request, whose method, headers and time limit must come along.
    return input instanceof Request ? real(new Request(here, input), init) : real(here, init);
  };
}

/** Makes every time limit short, and records what was asked for. */
export function shortTimeouts(ms = 150): number[] {
  const asked: number[] = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((n) => (asked.push(n), timeout(ms)));
  return asked;
}

/** Everything written to the console, as one text. */
export function watchLog(): () => string {
  const spies = (["error", "warn", "log"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  return () => spies.flatMap((s) => s.mock.calls.flat()).map((v) => (v instanceof Error ? `${v.name} ${v.message} ${v.stack} ${JSON.stringify(v)}` : String(v))).join("\n");
}
