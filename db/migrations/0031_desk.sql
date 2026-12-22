-- The desk: a stored score, who is working each lead, notes and callback alerts.

alter table leads
  add column score int not null default 0,
  add column score_reasons jsonb not null default '[]',
  -- Null means "work the score out again". The desk does that on its next read, which covers every lead that
  -- existed before this migration. After changing the weights: update leads set scored_at = null;
  add column scored_at timestamptz,
  add column last_seen_at timestamptz,
  add column status text not null default 'new'
    check (status in ('new', 'contacted', 'visit_booked', 'booked', 'lost')),
  add column owner_id int references staff (id),
  add column changed_at timestamptz not null default now();

create index leads_rank on leads (score desc, last_seen_at desc);
create index leads_changed on leads (changed_at);
create index leads_unscored on leads (id) where scored_at is null;

-- The desk asks only for leads changed since its last read. Doing this in a trigger means no code path can forget.
create function touch_lead() returns trigger language plpgsql as $$
begin
  if new.changed_at is not distinct from old.changed_at then
    new.changed_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger leads_touch before update on leads for each row execute function touch_lead();

-- Notes and callbacks go with the lead when a buyer deletes their data.
create table lead_notes (
  id serial primary key,
  lead_id text not null references leads (id) on delete cascade,
  staff_id int not null references staff (id),
  body text not null,
  created_at timestamptz not null default now()
);
create index lead_notes_lead on lead_notes (lead_id, created_at);
create trigger lead_notes_append_only before update on lead_notes
  for each row execute function refuse_change();

-- One row per callback request that sales must answer.
create table callback_requests (
  id serial primary key,
  lead_id text not null references leads (id) on delete cascade,
  slug text,
  channel text not null default 'call',
  requested_at timestamptz not null default now(),
  notified_at timestamptz,
  answered_at timestamptz,
  escalated_at timestamptz
);
create index callback_requests_open on callback_requests (lead_id) where answered_at is null;
