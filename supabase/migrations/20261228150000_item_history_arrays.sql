-- One row per Exchange item and currency holding its days as parallel arrays, as stash_item_history does (ADR 0016).
set local statement_timeout = 0;

alter table items add column id integer generated always as identity;
alter table items add constraint items_id_key unique (id);

drop trigger item_history_records_league_last_day on item_history;
alter table item_history drop constraint item_history_pkey;
alter table item_history rename to item_history_by_day;

create table item_history (
  item_row_id integer references items (id) on delete cascade,
  pair_id smallint references currencies (id),
  days date[] not null,
  rates double precision[] not null,
  volumes double precision[] not null,
  primary key (item_row_id, pair_id),
  check (strictly_ascending(days)),
  check (
    cardinality(days) > 0
    and cardinality(rates) = cardinality(days)
    and cardinality(volumes) = cardinality(days)
  )
);

insert into currencies (item_id)
select distinct pair from item_history_by_day h
where not exists (select 1 from currencies c where c.item_id = h.pair)
order by pair;

insert into item_history (item_row_id, pair_id, days, rates, volumes)
select i.id, c.id,
  array_agg(h.day order by h.day),
  array_agg(h.rate order by h.day),
  array_agg(h.volume order by h.day)
from item_history_by_day h
join items i on i.realm = h.realm and i.league = h.league and i.item_id = h.item_id
join currencies c on c.item_id = h.pair
group by i.id, c.id;

do $$
begin
  if (select count(*) from item_history_by_day)
    <> (select coalesce(sum(cardinality(days)), 0) from item_history) then
    raise exception 'Exchange history conversion lost days';
  end if;
end
$$;

drop table item_history_by_day;

create or replace function public.record_league_last_day() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.leagues l
  set last_day = n.last_day
  from (
    select i.realm, i.league, max(r.days[cardinality(r.days)]) as last_day
    from new_rows r
    join public.items i on i.id = r.item_row_id
    group by i.realm, i.league
  ) n
  where l.realm = n.realm and l.name = n.league and (l.last_day is null or l.last_day < n.last_day);
  return null;
end;
$$;

-- Two triggers because one with a transition table takes a single event, and a new day of a stored item is an update.
create trigger item_history_records_league_last_day_on_insert
after insert on item_history
referencing new table as new_rows
for each statement execute function public.record_league_last_day();

create trigger item_history_records_league_last_day_on_update
after update on item_history
referencing new table as new_rows
for each statement execute function public.record_league_last_day();

grant select, insert, update on item_history to sync_writer;
grant select on item_history to site_reader;

alter table item_history enable row level security;

create policy sync_writer_select on item_history for select to sync_writer using (true);
create policy sync_writer_insert on item_history for insert to sync_writer with check (true);
create policy sync_writer_update on item_history for update to sync_writer using (true) with check (true);

create policy site_reader_select on item_history for select to site_reader using (true);
