// Asks the running app to escalate callback requests nobody has answered. For a timer on the server, every five
// minutes: `node scripts/escalate.mjs`, with the same JOB_KEY the app has. It goes through the app because the
// app holds the database and the message settings.
const url = `${process.env.APP_URL ?? "http://127.0.0.1:3000"}/api/desk/escalate`;
try {
  const res = await fetch(url, {
    method: "POST",
    headers: { "x-job-key": process.env.JOB_KEY ?? "" },
    signal: AbortSignal.timeout(60_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `The app answered ${res.status}.`);
  if (body.escalated) console.log(`Escalated ${body.escalated} callback request(s).`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
