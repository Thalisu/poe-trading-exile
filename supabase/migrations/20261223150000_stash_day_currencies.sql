-- Null means the running pass has not settled the type's days yet.
alter table stash_overviews add column day_currencies jsonb null;
