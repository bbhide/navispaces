-- The tables as lib/db.ts created them before migrations existed. "if not exists" lets a database made by
-- that older code take this file without change.
create table if not exists leads (
  id text primary key,
  phone text unique not null,
  created_at timestamptz not null default now(),
  consent_contact boolean not null default false,
  consent_contact_at timestamptz,
  consent_alerts boolean not null default false,
  consent_alerts_at timestamptz,
  last_enquiry_at timestamptz,
  is_sample boolean not null default false
);
create table if not exists visitors (
  id text primary key,
  lead_id text,
  first_seen timestamptz not null default now()
);
create table if not exists events (
  id bigserial primary key,
  visitor_id text not null,
  type text not null,
  slug text,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_visitor on events (visitor_id, created_at);
create table if not exists otps (
  phone text primary key,
  code text not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);
create table if not exists sessions (
  token text primary key,
  lead_id text not null,
  created_at timestamptz not null default now()
);
create table if not exists consent_log (
  id bigserial primary key,
  lead_id text not null,
  kind text not null,
  granted boolean not null,
  wording text not null,
  created_at timestamptz not null default now()
);
