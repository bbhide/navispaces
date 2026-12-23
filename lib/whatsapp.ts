import { SITE } from "./site";
import { neverReached } from "./sms";

/**
 * Alerts to buyers on WhatsApp.
 *
 * WHATSAPP_SENDER=template  the WhatsApp Business API with an approved template. The default in production.
 *                           Needs WHATSAPP_API_URL (https://graph.facebook.com/<version>/<phone number id>/messages), WHATSAPP_API_TOKEN
 *                           and WHATSAPP_ALERT_TEMPLATE; WHATSAPP_TEMPLATE_LANG defaults to "en".
 * WHATSAPP_SENDER=log       writes the message to the console, without the number. The default in development.
 */
export interface AlertMessage {
  phone: string; // ten digits. Never logged
  project: string;
  changes: string;
  url: string;
}

/** Resolves to false only when the message certainly did not go, because the caller then tries again. */
export type Sender = (m: AlertMessage) => Promise<boolean>;

export const stopUrl = () => `${SITE.url}/saved`;

export function alertText(m: AlertMessage): string {
  return `${m.project} has changed. ${m.changes}. See it: ${m.url} To stop these alerts, open ${stopUrl()} and turn them off.`;
}

const log: Sender = async (m) => {
  console.log(`whatsapp (not sent, development only): ${alertText(m)}`);
  return true;
};

/** WhatsApp refuses a variable that holds a line break, a tab or more than four spaces together. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * A template message through Meta's own WhatsApp Cloud API. Other providers, MSG91 among them, use another shape
 * and will not work here. Checked against a local stand-in only: we have no number or template yet. The template
 * body takes four numbered variables, in this order: project name, what changed, the project page, the page where
 * alerts are turned off.
 */
function template(): Sender | null {
  const { WHATSAPP_API_URL: url, WHATSAPP_API_TOKEN: token, WHATSAPP_ALERT_TEMPLATE: name } = process.env;
  if (!url || !token || !name) return null;
  const code = process.env.WHATSAPP_TEMPLATE_LANG || "en";
  return async (m) => {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: `+91${m.phone}`,
          type: "template",
          template: {
            name,
            language: { code },
            components: [{ type: "body", parameters: [m.project, m.changes, m.url, stopUrl()].map((text) => ({ type: "text", text: oneLine(text) })) }],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      if (neverReached(e)) {
        console.error("whatsapp: the provider could not be reached");
        return false;
      }
      console.error("whatsapp: no answer. The message may have gone, so it is not sent again");
      return true;
    }
    const reply = (await res.json().catch(() => null)) as { messages?: { id?: string; message_status?: string }[]; error?: { code?: unknown } } | null;
    const sent = reply?.messages?.[0];
    if (res.ok && sent?.id) {
      // Held or paused by Meta for its quality check. It is theirs now: sending again would make two.
      if (sent.message_status && sent.message_status !== "accepted") console.warn("whatsapp: the provider took a message but is holding it");
      return true;
    }
    // The reply's text is not logged: it can repeat the number. The code is explained in Meta's list of error codes.
    const reason = Number.isInteger(reply?.error?.code) ? `, code ${reply!.error!.code}` : "";
    console.error(`whatsapp: the provider did not take the message (HTTP ${res.status}${reason})`);
    // A gateway's own error page says nothing about whether the message got through behind it.
    return !reply && (res.status === 502 || res.status === 504);
  };
}

/** Null when nothing here can really send, so that alerts stay queued rather than being marked as sent. */
export function getSender(): Sender | null {
  const production = process.env.NODE_ENV === "production";
  const name = process.env.WHATSAPP_SENDER || (production ? "template" : "log");
  if (name === "template") return template();
  return name === "log" && !production ? log : null;
}
