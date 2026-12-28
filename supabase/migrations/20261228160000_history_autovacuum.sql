-- Recording an item rewrites its whole row and leaves the old one dead. Vacuuming at 5% of the table instead of the
-- default 20% lets the next writes reuse that space, on a database with a 500 MB quota (ADR 0016).
alter table stash_item_history set (autovacuum_vacuum_scale_factor = 0.05);
alter table item_history set (autovacuum_vacuum_scale_factor = 0.05);
