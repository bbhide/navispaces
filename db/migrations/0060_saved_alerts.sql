-- A buyer's saved projects, and the price and possession alerts made from them. Both go with the lead row, so
-- "Delete my data" and the retention job remove them without naming them.
create table saved_projects (
  lead_id text not null references leads (id) on delete cascade,
  project_id int not null references projects (id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (lead_id, project_id)
);
create index saved_projects_project on saved_projects (project_id);

create table alerts (
  id int generated always as identity primary key,
  lead_id text not null references leads (id) on delete cascade,
  project_id int not null references projects (id) on delete cascade,
  changes jsonb not null, -- {"possession": {"old": "2028-06", "new": "2028-12"}}
  status text not null default 'pending' check (status in ('pending', 'sent', 'skipped')),
  reason text, -- why it was skipped
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
-- Later changes join the message still waiting, so a buyer never has two queued for one project.
create unique index alerts_one_pending on alerts (lead_id, project_id) where status = 'pending';
create index alerts_lead on alerts (lead_id, sent_at);
create index alerts_sent on alerts (sent_at) where status = 'sent';

-- The last row of catalogue_changes the alert queue has read.
create table alert_cursor (
  one boolean primary key default true check (one),
  last_change_id int not null
);
-- Nobody could have saved anything before this, so history is not read.
insert into alert_cursor (last_change_id) select coalesce(max(id), 0) from catalogue_changes;
