export interface Problem {
  error: string;
  reasons: string[];
  /** The server will do it if asked again with `confirmed`. `moveTo` is the area the project would go to, or null for none. */
  confirm?: { moveTo: string | null };
}

/** Sends a change to an admin route. Answers with its JSON, or with what went wrong in words staff can read. */
export async function send<T = unknown>(url: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | ({ ok: false } & Problem)> {
  const form = body instanceof FormData;
  try {
    const res = await fetch(url, {
      method,
      headers: form ? undefined : { "content-type": "application/json" },
      body: form ? body : JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, data: data as T };
    const error = data?.error ?? (res.status === 413 ? "That file is too large for the server." : `It was not saved (error ${res.status}). Try again.`);
    return { ok: false, error, reasons: data?.reasons ?? [], confirm: data?.confirm };
  } catch {
    return { ok: false, error: "The site could not be reached. Check your connection and try again.", reasons: [] };
  }
}
