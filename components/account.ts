import type { Me } from "./Auth";

/*
 * What the account menu asks the server to do. Kept out of Header.tsx so it can be tested without a browser.
 * Nothing on the page may say a thing is done until the server has said so.
 */

/** Posts, and returns the reply, or the message to show when it did not work. */
export async function send<T = unknown>(url: string, body: unknown = {}): Promise<{ data: T; error?: undefined } | { data?: undefined; error: string }> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true }); // still sent if they leave the page straight away
  } catch {
    return { error: "Could not reach the server. Check your connection and try again." };
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data) return { data };
  return { error: data?.error ?? "That did not work. Try again." };
}

/**
 * Sends only the box that was changed: this page may be old, and the other box may have been changed elsewhere
 * since. Returns the message to show, or "".
 */
export async function changeConsent(me: Me, change: { contact: boolean } | { alerts: boolean }, setMe: (me: Me) => void): Promise<string> {
  setMe("contact" in change ? { ...me, consentContact: change.contact } : { ...me, consentAlerts: change.alerts });
  const { data, error } = await send<{ consentContact: boolean; consentAlerts: boolean }>("/api/consent", change);
  setMe(data ? { ...me, consentContact: data.consentContact, consentAlerts: data.consentAlerts } : me);
  return error ? `Your choice was not saved. ${error}` : "";
}

/** Signs out or deletes the account. The person stays signed in on the page unless it worked. */
export async function leave(how: "logout" | "delete", setMe: (me: null) => void): Promise<string> {
  const { error } = await send(how === "logout" ? "/api/logout" : "/api/me/delete");
  if (error) return `${how === "logout" ? "You are still signed in." : "Your data was not deleted."} ${error}`;
  setMe(null);
  return "";
}
