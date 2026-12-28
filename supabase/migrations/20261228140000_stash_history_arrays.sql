-- One row per Stash item holding its days as parallel arrays: a row per day spent about ten times its data on the
-- repeated text key, the row header and the primary key index, and filled the hosted disk (ADR 0016).
set local statement_timeout = 0;

create table currencies (
  id smallint generated always as identity primary key,
  item_id text not null unique
);

alter table stash_items add column id integer generated always as identity;
alter table stash_items add constraint stash_items_id_key unique (id);

-- Already gone on the hosted project, where it is dropped by hand first to free the disk this migration needs.
alter table stash_item_history drop constraint if exists stash_item_history_pkey;
alter table stash_item_history rename to stash_item_history_by_day;

-- Stands in for the day the primary key used to hold: an item's day stored twice is refused.
create function strictly_ascending(days date[]) returns boolean
language sql immutable strict parallel safe set search_path = ''
as $$
  select coalesce(bool_and(day > previous), true)
  from (select day, lag(day) over (order by position) as previous
    from unnest(days) with ordinality as d(day, position)) steps
  where previous is not null
$$;

create table stash_item_history (
  stash_item_id integer primary key references stash_items (id) on delete cascade,
  days date[] not null,
  rates double precision[] not null,
  listings integer[] not null,
  pair_ids smallint[] not null,
  check (strictly_ascending(days)),
  check (
    cardinality(days) > 0
    and cardinality(rates) = cardinality(days)
    and cardinality(listings) = cardinality(days)
    and cardinality(pair_ids) = cardinality(days)
  )
);

insert into currencies (item_id)
select distinct pair from stash_item_history_by_day order by pair;

-- League by League, so the sort of one League is all the temporary disk it takes at once.
do $$
declare
  converted record;
begin
  for converted in select realm, name from leagues order by realm, name loop
    insert into stash_item_history (stash_item_id, days, rates, listings, pair_ids)
    select i.id,
      array_agg(h.day order by h.day),
      array_agg(h.rate order by h.day),
      array_agg(h.listings order by h.day),
      array_agg(c.id order by h.day)
    from stash_item_history_by_day h
    join stash_items i
      on i.realm = h.realm and i.league = h.league and i.type = h.type and i.item_id = h.item_id
    join currencies c on c.item_id = h.pair
    where h.realm = converted.realm and h.league = converted.name
    group by i.id;
  end loop;

  if (select count(*) from stash_item_history_by_day)
    <> (select coalesce(sum(cardinality(days)), 0) from stash_item_history) then
    raise exception 'stash history conversion lost days';
  end if;
end
$$;

drop table stash_item_history_by_day;

grant select, insert on currencies to sync_writer;
grant select, insert, update on stash_item_history to sync_writer;
grant select on currencies, stash_item_history to site_reader;

alter table currencies enable row level security;
alter table stash_item_history enable row level security;

create policy sync_writer_select on currencies for select to sync_writer using (true);
create policy sync_writer_insert on currencies for insert to sync_writer with check (true);

create policy sync_writer_select on stash_item_history for select to sync_writer using (true);
create policy sync_writer_insert on stash_item_history for insert to sync_writer with check (true);
create policy sync_writer_update on stash_item_history for update to sync_writer using (true) with check (true);

create policy site_reader_select on currencies for select to site_reader using (true);
create policy site_reader_select on stash_item_history for select to site_reader using (true);
