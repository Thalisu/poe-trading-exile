-- Under row-level security (site_reader) Postgres cannot answer max(day) from an index and reads every history row of
-- the League, so the League's last stored day is kept on the League itself.
alter table leagues add column last_day date null;

update leagues l
set last_day = (select max(h.day) from item_history h where h.realm = l.realm and h.league = l.name);

create function public.record_league_last_day() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.leagues l
  set last_day = n.last_day
  from (select realm, league, max(day) as last_day from new_rows group by realm, league) n
  where l.realm = n.realm and l.name = n.league and (l.last_day is null or l.last_day < n.last_day);
  return null;
end;
$$;

create trigger item_history_records_league_last_day
after insert on item_history
referencing new table as new_rows
for each statement execute function public.record_league_last_day();

drop index item_history_league_last_day;
