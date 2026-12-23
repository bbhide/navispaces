// Asks the running app to queue and send price and possession alerts. For a timer on the server, every fifteen
// minutes: `node scripts/send-alerts.mjs`, with the same JOB_KEY the app has. It goes through the app because the
// app holds the database and the message settings. Running it at night is safe: the app holds messages until 09:00.
const url = `${process.env.APP_URL ?? "http://127.0.0.1:3000"}/api/saved/alerts-job`;
try {
  const res = await fetch(url, {
    method: "POST",
    headers: { "x-job-key": process.env.JOB_KEY ?? "" },
    signal: AbortSignal.timeout(300_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `The app answered ${res.status}.`);
  if (body.queued || body.sent || body.skipped) console.log(`Alerts: ${body.queued} queued, ${body.sent} sent, ${body.skipped} skipped, ${body.held} waiting.`);
  if (body.problem) throw new Error(`Alerts stopped: ${body.problem}. ${body.held} waiting; the next run tries again.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
