-- What the admin panel needs beyond the catalogue. Staff-owned, like the tables it adds to.

alter table price_points add column if not exists note text; -- for staff; not shown to the public

-- Who confirmed the pin, and when. Empty when position_checked is false.
alter table projects add column if not exists position_checked_by text;
alter table projects add column if not exists position_checked_at timestamptz;

-- A spreadsheet between its preview and its confirmation. Only what was read from the file is kept, not the file.
create table sheet_uploads (
  id text primary key,
  who text not null, -- staff email. Only this person can confirm it
  file_name text not null,
  rows jsonb not null,
  plan_hash text not null, -- of the preview shown. If the same rows would now do something else, it must be previewed again
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
