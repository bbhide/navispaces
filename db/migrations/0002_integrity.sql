-- Foreign keys, the indexes they and the desk need, and an expiry on sessions.

-- Rows left behind by a delete that stopped half way would make the constraints fail, so clear them first.
delete from sessions s where not exists (select 1 from leads l where l.id = s.lead_id);
delete from events e where not exists (select 1 from visitors v where v.id = e.visitor_id);
update visitors v set lead_id = null
  where lead_id is not null and not exists (select 1 from leads l where l.id = v.lead_id);

-- Erasing a person erases their browsers, what those browsers did, and their sign-ins.
alter table visitors add constraint visitors_lead_fk foreign key (lead_id) references leads (id) on delete cascade;
alter table events add constraint events_visitor_fk foreign key (visitor_id) references visitors (id) on delete cascade;
alter table sessions add constraint sessions_lead_fk foreign key (lead_id) references leads (id) on delete cascade;

-- The consent log is the record of what wording was agreed to and when. It must not vanish as a side effect of
-- deleting a lead, so the row stays and only loses its link to the person. Code that means to erase it deletes
-- it by lead_id before deleting the lead.
alter table consent_log alter column lead_id drop not null;
update consent_log c set lead_id = null where not exists (select 1 from leads l where l.id = c.lead_id);
alter table consent_log add constraint consent_log_lead_fk foreign key (lead_id) references leads (id) on delete set null;

create index visitors_lead on visitors (lead_id);
create index sessions_lead on sessions (lead_id);
create index consent_log_lead on consent_log (lead_id);
create index events_created on events (created_at);

alter table sessions add column expires_at timestamptz;
update sessions set expires_at = created_at + interval '60 days';
alter table sessions alter column expires_at set default now() + interval '60 days';
alter table sessions alter column expires_at set not null;
