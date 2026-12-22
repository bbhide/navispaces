-- Who accepted that far fewer registrations than last time is real, on a run that would otherwise have been refused.
alter table import_runs add column fall_accepted_by text; -- "script", or a staff email
