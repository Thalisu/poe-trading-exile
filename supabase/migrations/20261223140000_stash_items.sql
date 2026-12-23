create table stash_passes (
  realm text,
  league text,
  started_at timestamptz not null,
  running boolean not null,
  total integer not null check (total > 0),
  settled integer not null check (settled between 0 and total),
  last_completed_at timestamptz null,
  check (running or last_completed_at is not null),
  primary key (realm, league),
  foreign key (realm, league) references leagues on delete cascade
);

create table stash_overviews (
  realm text,
  league text,
  type text,
  overview_etag text null,
  priced_in text null,
  primary key (realm, league, type),
  foreign key (realm, league) references leagues on delete cascade
);

create table stash_items (
  realm text,
  league text,
  type text,
  item_id text,
  name text not null,
  variant text null,
  image text null,
  listed boolean not null default true,
  history_etag text null,
  settled_at timestamptz null,
  primary key (realm, league, type, item_id),
  foreign key (realm, league) references leagues on delete cascade
);

create table stash_item_history (
  realm text,
  league text,
  type text,
  item_id text,
  pair text,
  day date,
  rate double precision not null,
  listings integer not null,
  primary key (realm, league, type, item_id, pair, day),
  foreign key (realm, league, type, item_id) references stash_items on delete cascade
);

grant select, insert, update on stash_passes, stash_overviews, stash_items, stash_item_history to sync_writer;
grant select on stash_passes, stash_overviews, stash_items, stash_item_history to site_reader;

alter table stash_passes enable row level security;
alter table stash_overviews enable row level security;
alter table stash_items enable row level security;
alter table stash_item_history enable row level security;

create policy sync_writer_select on stash_passes for select to sync_writer using (true);
create policy sync_writer_insert on stash_passes for insert to sync_writer with check (true);
create policy sync_writer_update on stash_passes for update to sync_writer using (true) with check (true);

create policy sync_writer_select on stash_overviews for select to sync_writer using (true);
create policy sync_writer_insert on stash_overviews for insert to sync_writer with check (true);
create policy sync_writer_update on stash_overviews for update to sync_writer using (true) with check (true);

create policy sync_writer_select on stash_items for select to sync_writer using (true);
create policy sync_writer_insert on stash_items for insert to sync_writer with check (true);
create policy sync_writer_update on stash_items for update to sync_writer using (true) with check (true);

create policy sync_writer_select on stash_item_history for select to sync_writer using (true);
create policy sync_writer_insert on stash_item_history for insert to sync_writer with check (true);
create policy sync_writer_update on stash_item_history for update to sync_writer using (true) with check (true);

create policy site_reader_select on stash_passes for select to site_reader using (true);
create policy site_reader_select on stash_overviews for select to site_reader using (true);
create policy site_reader_select on stash_items for select to site_reader using (true);
create policy site_reader_select on stash_item_history for select to site_reader using (true);
