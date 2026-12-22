import { expect, test } from "vitest";
import { q, tx } from "@/lib/db";
import { purge } from "@/scripts/retention.mjs";

test("deletes what is past its date and keeps the rest", async () => {
  await q(`insert into leads (id, phone, created_at) values
    ('idle', '9000000001', now() - interval '25 months'),
    ('back', '9000000002', now() - interval '25 months'),
    ('new', '9000000003', now())`);
  await q(`insert into visitors (id, lead_id, first_seen) values
    ('v-idle', 'idle', now() - interval '25 months'), ('v-back', 'back', now() - interval '25 months'),
    ('v-old', null, now() - interval '100 days'), ('v-mixed', null, now() - interval '100 days')`);
  await q(`insert into events (visitor_id, type, created_at) values
    ('v-idle', 'login', now() - interval '25 months'), ('v-back', 'login', now() - interval '3 months'),
    ('v-old', 'search', now() - interval '95 days'),
    ('v-mixed', 'search', now() - interval '95 days'), ('v-mixed', 'search', now())`);
  await q(`insert into consent_log (lead_id, kind, granted, wording) values ('idle', 'contact', true, 'w'), ('back', 'contact', true, 'w')`);
  await q(`insert into sessions (token, lead_id, expires_at) values
    ('a', 'new', now() - interval '1 day'), ('b', 'new', now() + interval '1 day')`);
  await q(`insert into otps (phone, code_hash, expires_at, locked_until) values
    ('9000000004', 'h', now() - interval '1 minute', null),
    ('9000000005', 'h', now() - interval '1 minute', now() + interval '4 minutes')`);
  await q(`insert into otp_sends (phone_hash, ip_hash, created_at) values ('p', 'i', now() - interval '3 days'), ('p', 'i', now())`);

  expect(await tx(purge)).toEqual({
    sessions: 1, codes: 1, sendRecords: 1, anonymousEvents: 2, anonymousVisitors: 1, idleLeads: 1,
  });
  expect((await q("select id from leads order by id")).map((r) => r.id)).toEqual(["back", "new"]);
  expect((await q("select id from visitors order by id")).map((r) => r.id)).toEqual(["v-back", "v-mixed"]);
  expect(await q("select lead_id from consent_log")).toEqual([{ lead_id: "back" }]);
});
