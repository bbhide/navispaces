import { SITE } from "./site";

/**
 * Alerts to buyers on WhatsApp.
 *
 * WHATSAPP_SENDER=template  the WhatsApp Business API with an approved template. The default in production.
 *                           Needs WHATSAPP_API_URL (the .../<phone number id>/messages address), WHATSAPP_API_TOKEN
 *                           and WHATSAPP_ALERT_TEMPLATE; WHATSAPP_TEMPLATE_LANG defaults to "en".
 * WHATSAPP_SENDER=log       writes the message to the console, without the number. The default in development.
 */
export interface AlertMessage {
  phone: string; // ten digits. Never logged
  project: string;
  changes: string;
  url: string;
}

/** Resolves to true only when the message has really been handed over. */
export type Sender = (m: AlertMessage) => Promise<boolean>;

export const stopUrl = () => `${SITE.url}/saved`;

export function alertText(m: AlertMessage): string {
  return `${m.project} has changed. ${m.changes}. See it: ${m.url} To stop these alerts, open ${stopUrl()} and turn them off.`;
}

const log: Sender = async (m) => {
  console.log(`whatsapp (not sent, development only): ${alertText(m)}`);
  return true;
};

/**
 * Not yet tested against a provider: written from the WhatsApp Cloud API's template message shape, before our
 * number and template exist. The template body takes four variables, in this order: project name, what changed,
 * the project page, the page where alerts are turned off.
 */
function template(): Sender | null {
  const { WHATSAPP_API_URL: url, WHATSAPP_API_TOKEN: token, WHATSAPP_ALERT_TEMPLATE: name } = process.env;
  if (!url || !token || !name) return null;
  const code = process.env.WHATSAPP_TEMPLATE_LANG || "en";
  return async (m) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: `91${m.phone}`,
        type: "template",
        template: {
          name,
          language: { code },
          components: [{ type: "body", parameters: [m.project, m.changes, m.url, stopUrl()].map((text) => ({ type: "text", text })) }],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // The reply's text is not logged: it can repeat the number.
    if (!res.ok) console.error(`whatsapp: the provider answered ${res.status}`);
    return res.ok;
  };
}

/** Null when nothing here can really send, so that alerts stay queued rather than being marked as sent. */
export function getSender(): Sender | null {
  const production = process.env.NODE_ENV === "production";
  const name = process.env.WHATSAPP_SENDER || (production ? "template" : "log");
  if (name === "template") return template();
  return name === "log" && !production ? log : null;
}
