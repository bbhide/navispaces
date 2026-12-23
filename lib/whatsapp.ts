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

/**
 * true: the provider has the message. "unsure": it may have gone, so it must not be sent again. false: refused for
 * this one buyer. Throws CannotSend when nothing can go to anyone, so the message did not go and no other should be tried.
 */
export type Sender = (m: AlertMessage) => Promise<boolean | "unsure">;

/** The words are for the log and the timer's output. They never hold a number. */
export class CannotSend extends Error {}

export const stopUrl = () => `${SITE.url}/saved`;

export function alertText(m: AlertMessage): string {
  return `${m.project} has changed. ${m.changes}. See it: ${m.url} To stop these alerts, open ${stopUrl()} and turn them off.`;
}

const log: Sender = async (m) => {
  console.log(`whatsapp (not sent, development only): ${alertText(m)}`);
  return true;
};

/**
 * Meta's codes for a refusal about one buyer (its Cloud API error list, read December 2026): blocked us, chosen for an
 * experiment, our own number, not on WhatsApp, has had enough marketing, opted out, too many to this one number.
 * Every other code is about our account, template or request, or is unknown, and would meet the next buyer too.
 */
const ONE_BUYER = new Set<unknown>([130403, 130472, 131021, 131026, 131049, 131050, 131056]);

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
  // The address itself is left out of the message, in case a key was pasted into it.
  if (!URL.canParse(url) || new URL(url).protocol !== "https:") throw new CannotSend("WHATSAPP_API_URL is not a full address starting with https://");
  const lang = process.env.WHATSAPP_TEMPLATE_LANG || "en";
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
            language: { code: lang },
            components: [{ type: "body", parameters: [m.project, m.changes, m.url, stopUrl()].map((text) => ({ type: "text", text: oneLine(text) })) }],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      if (neverReached(e)) throw new CannotSend("the provider could not be reached");
      console.error("whatsapp: no answer. The message may have gone, so it is not sent again");
      return "unsure";
    }
    const reply = (await res.json().catch(() => null)) as { messages?: { id?: string; message_status?: string }[]; error?: { code?: unknown } } | null;
    const sent = reply?.messages?.[0];
    if (res.ok && sent?.id) {
      // Held or paused by Meta for its quality check. It is theirs now: sending again would make two.
      if (sent.message_status && sent.message_status !== "accepted") console.warn("whatsapp: the provider took a message but is holding it");
      return true;
    }
    // The reply's text is not logged: it can repeat the number. The code is explained in Meta's list of error codes.
    const code = reply?.error?.code;
    const reason = `HTTP ${res.status}${Number.isInteger(code) ? `, code ${code}` : ""}`;
    // A yes we cannot read, or a gateway's own error page, says nothing about whether the message got through.
    if (!reply?.error && (res.ok || res.status >= 500)) {
      console.error(`whatsapp: an answer we cannot read (${reason}). The message may have gone, so it is not sent again`);
      return "unsure";
    }
    if (!ONE_BUYER.has(code)) throw new CannotSend(`the provider did not take the message (${reason})`);
    console.error(`whatsapp: refused for one buyer (${reason})`);
    return false;
  };
}

/** Null when nothing here can really send, so that alerts stay queued. Throws CannotSend when a setting is wrong. */
export function getSender(): Sender | null {
  const production = process.env.NODE_ENV === "production";
  const name = process.env.WHATSAPP_SENDER || (production ? "template" : "log");
  if (name === "template") return template();
  return name === "log" && !production ? log : null;
}
