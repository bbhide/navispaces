// Asks the running app to send waiting leads to the customer's CRM. For a timer on the server, every two minutes:
// `node scripts/sync-crm.mjs`, with the same JOB_KEY the app has. It goes through the app because the app holds the
// database and the CRM's settings. With the sync off (no CRM_SENDER) it does nothing.
//
//   npm run crm:sync                       sends what is waiting
//   npm run crm:sync -- --all --dry-run    counts the leads that --all would queue
//   npm run crm:sync -- --all              queues every lead that may be contacted now; the timer sends them
import { parseArgs } from "node:util";

const url = `${process.env.APP_URL ?? "http://127.0.0.1:3000"}/api/crm/sync`;
try {
  const args = parseArgs({ options: { all: { type: "boolean" }, "dry-run": { type: "boolean" } } }).values;
  if (args["dry-run"] && !args.all) throw new Error("--dry-run goes with --all.");
  const res = await fetch(url, {
    method: "POST",
    headers: { "x-job-key": process.env.JOB_KEY ?? "", "content-type": "application/json" },
    body: JSON.stringify({ all: Boolean(args.all), dryRun: Boolean(args["dry-run"]) }),
    signal: AbortSignal.timeout(300_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `The app answered ${res.status}.`);
  if (args.all) console.log(`${body.contactable} lead(s) may be contacted. ${body.queued} ${args["dry-run"] ? "would be" : "were"} queued.`);
  if (body.sent || body.refused) console.log(`CRM: ${body.sent} sent (${body.stopped} of them "do not contact"), ${body.refused} refused, ${body.waiting} waiting.`);
  if (body.problem) throw new Error(`The CRM sync stopped: ${body.problem}. ${body.waiting} waiting; the next run tries again.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
