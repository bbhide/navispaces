-- Staff sign-in with an email and a password (lib/staff-auth.ts). Used while Cloudflare Access is not set up.

-- "scrypt$N$r$p$salt$hash". Null: this person has not chosen a password yet, and cannot sign in with one.
alter table staff add column password_hash text, add column password_set_at timestamptz;

-- As for buyers, only the hash of a token is stored, so a copy of the database does not let anyone in.
create table staff_sessions (
  token text primary key,
  staff_id int not null references staff (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index staff_sessions_staff on staff_sessions (staff_id);

-- The link with which someone chooses a password. One each: a new one replaces the last, and using it deletes it.
create table staff_password_links (
  staff_id int primary key references staff (id) on delete cascade,
  token text unique not null,
  expires_at timestamptz not null
);

-- Wrong and unfinished tries. Hashes only. Deleted after two days (scripts/retention.mjs).
create table staff_tries (
  id bigserial primary key,
  email_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index staff_tries_at on staff_tries (created_at);
