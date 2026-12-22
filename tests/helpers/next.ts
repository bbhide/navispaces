import { AsyncLocalStorage } from "node:async_hooks";
import { NextRequest } from "next/server";

/** Stand-ins for the request-scoped parts of Next, and the browser that drives them. Import from "../helpers". */

type Attributes = Record<string, unknown>;
interface SetCookie {
  name: string;
  value: string;
  options: Attributes;
}
interface Scope {
  jar: Map<string, string>;
  headers: Headers;
  set: SetCookie[];
  after: (() => unknown)[];
}

const scopes = new AsyncLocalStorage<Scope>();

function scope(what: string): Scope {
  const s = scopes.getStore();
  if (!s) throw new Error(`${what} was called outside a request. Run the code through call() from tests/helpers.`);
  return s;
}

function store(s: Scope, name: string, value: string, options: Attributes = {}) {
  const expires = options.expires === undefined ? Infinity : new Date(options.expires as string | number | Date).getTime();
  const gone = (options.maxAge !== undefined && Number(options.maxAge) <= 0) || expires <= Date.now();
  if (gone) s.jar.delete(name);
  else s.jar.set(name, value);
  s.set.push({ name, value, options });
}

export const headersModule = {
  async headers() {
    return scope("headers()").headers;
  },
  async cookies() {
    const s = scope("cookies()");
    const all = () => [...s.jar].map(([name, value]) => ({ name, value }));
    const jar = {
      get: (name: string) => (s.jar.has(name) ? { name, value: s.jar.get(name)! } : undefined),
      getAll: (name?: string) => all().filter((c) => name === undefined || c.name === name),
      has: (name: string) => s.jar.has(name),
      set(a: string | ({ name: string; value: string } & Attributes), value?: string, options?: Attributes) {
        if (typeof a === "string") store(s, a, String(value), options);
        else {
          const { name, value: v, ...rest } = a;
          store(s, name, v, rest);
        }
        return jar;
      },
      delete(a: string | ({ name: string } & Attributes)) {
        const { name, ...rest } = typeof a === "string" ? { name: a } : a;
        store(s, name, "", { ...rest, maxAge: 0 });
        return jar;
      },
      toString: () => all().map((c) => `${c.name}=${c.value}`).join("; "),
    };
    return jar;
  },
  async draftMode() {
    return { isEnabled: false, enable() {}, disable() {} };
  },
};

export const serverModule = {
  async connection() {},
  /** Work a handler leaves for after the response. `call` waits for it, so a test can check its effect. */
  after(work: (() => unknown) | Promise<unknown>) {
    scope("after()").after.push(typeof work === "function" ? work : () => work);
  },
};

export interface CallOptions {
  method?: string;
  url?: string;
  body?: unknown;
  /** Added to the browser's cookies before the request, and kept. */
  cookies?: Record<string, string>;
  headers?: Record<string, string>;
  /** For a dynamic route: `{ slug: "x" }` arrives as `ctx.params`. */
  params?: Record<string, string | string[]>;
}

export interface CallResult {
  status: number;
  /** The parsed body, or null when it is not JSON. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests reach into bodies of many shapes
  json: any;
  text: string;
  headers: Headers;
  /** Every cookie the browser holds after the response. */
  cookies: Record<string, string>;
  /** The cookies this response set, with their options (httpOnly, maxAge and so on). */
  setCookies: SetCookie[];
}

// Handlers differ in their request and context types, so the helper accepts any of them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: any, ctx: any) => unknown;

/** Cookies a handler put on its Response itself rather than through cookies(). */
function readSetCookie(line: string): SetCookie {
  const [pair, ...attrs] = line.split(";").map((p) => p.trim());
  const cut = pair.indexOf("=");
  const options: Attributes = {};
  for (const a of attrs) {
    const [k, ...v] = a.split("=");
    const key = { "max-age": "maxAge", httponly: "httpOnly", samesite: "sameSite" }[k.toLowerCase()] ?? k.toLowerCase();
    options[key] = v.length ? (key === "maxAge" ? Number(v[0]) : v.join("=")) : true;
  }
  return { name: pair.slice(0, cut), value: decodeURIComponent(pair.slice(cut + 1)), options };
}

/** redirect() and notFound() work by throwing; Next turns them into responses, so do the same. */
function thrownResponse(e: unknown): Response {
  const digest = String((e as { digest?: unknown })?.digest ?? "");
  if (digest.startsWith("NEXT_REDIRECT")) {
    const parts = digest.split(";");
    return new Response(null, { status: Number(parts.at(-2)), headers: { location: parts.slice(2, -2).join(";") } });
  }
  const code = /^NEXT_HTTP_ERROR_FALLBACK;(\d+)$/.exec(digest);
  if (code) return new Response(null, { status: Number(code[1]) });
  throw e;
}

/** One browser with its own cookies. */
export function browser() {
  const jar = new Map<string, string>();

  async function call(handler: Handler, o: CallOptions = {}): Promise<CallResult> {
    for (const [k, v] of Object.entries(o.cookies ?? {})) jar.set(k, v);
    const headers = new Headers(o.headers);
    if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; "));
    let body: BodyInit | undefined;
    if (o.body !== undefined) {
      const raw = typeof o.body === "string" || [FormData, URLSearchParams, Blob, ArrayBuffer, Uint8Array].some((t) => o.body instanceof t);
      body = raw ? (o.body as BodyInit) : JSON.stringify(o.body);
      if (!raw && !headers.has("content-type")) headers.set("content-type", "application/json");
    }
    const url = new URL(o.url ?? "/", "http://localhost:3000");
    const req = new NextRequest(url, { method: o.method ?? (body === undefined ? "GET" : "POST"), headers, body });
    const s: Scope = { jar, headers: req.headers, set: [], after: [] };

    return scopes.run(s, async () => {
      let res: Response;
      try {
        res = (await handler(req, { params: Promise.resolve(o.params ?? {}) })) as Response;
      } catch (e) {
        res = thrownResponse(e);
      }
      for (const line of res.headers.getSetCookie()) {
        const c = readSetCookie(line);
        store(s, c.name, c.value, c.options);
      }
      const text = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {}
      for (const work of s.after) await work();
      return { status: res.status, json, text, headers: res.headers, cookies: Object.fromEntries(jar), setCookies: s.set };
    });
  }

  return { call, resetCookies: () => jar.clear() };
}
