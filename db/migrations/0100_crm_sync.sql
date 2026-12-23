-- The sync of leads to the customer's own CRM (lib/crm.ts). One row per lead that was ever queued. It goes with the
-- lead, so "Delete my data" and the retention job remove it without naming it. Sample leads never get a row.

-- The project they like most and how much, as "<slug> <level>", kept with the score so that a change can be seen.
alter table leads add column top_interest text;

create table crm_sync (
  lead_id text primary key references leads (id) on delete cascade,
  -- pending: waiting for the job. sent: the CRM has the latest. skipped: never sent, because we may not contact them.
  -- failed: refused too many times; the next thing the buyer does queues it again.
  status text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'failed')),
  reason text not null,
  -- Goes up each time the lead is queued, so something that happens during a send is not lost.
  version int not null default 1,
  attempts int not null default 0,
  next_try_at timestamptz not null default now() + interval '1 minute',
  -- When the number first went to the CRM, or may have: after a time-out nobody can tell.
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  -- The CRM has been told not to contact them, and nothing more goes until they may be contacted again.
  stopped boolean not null default false,
  last_error text, -- a short code, never the CRM's own words: they can repeat the number
  payload_hash text,
  crm_lead_id text,
  -- The newest event already told as a timeline entry.
  last_event_id bigint not null default 0
);
create index crm_sync_due on crm_sync (next_try_at) where status = 'pending';
