import type postgres from "postgres";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import type { StashType } from "@/lib/economy/realms";
import type {
  ImagePath,
  IsoDay,
  ItemId,
  LeagueDay,
  LeagueRef,
  ListingCount,
  Rate,
  StashItemId,
  StashVariant,
} from "@/lib/economy/types";
import type { StashInputs } from "@/lib/store/stash-contract";

type ItemRow = {
  itemId: StashItemId;
  name: string;
  variant: StashVariant | null;
  image: ImagePath | null;
  /** The four arrays are parallel, one position per day, days ascending. */
  days: IsoDay[];
  rates: Rate[];
  listings: ListingCount[];
  pairIds: number[];
};

/**
 * One row for the whole League and type, on the model of `queryRankingInputs`. Each item's stored arrays are sliced to
 * the Window and sent whole: a type can hold thousands of items, and unnesting them into a JSON value per day took two to
 * three times as long.
 */
export async function queryStashInputs(
  sql: postgres.Sql,
  {
    league,
    type,
    throughDay,
    base,
  }: {
    league: LeagueRef;
    type: StashType;
    throughDay: LeagueDay;
    base: ItemId;
  },
): Promise<StashInputs> {
  const [row] = await sql<
    {
      pivot: ItemId | null;
      dayZero: IsoDay | null;
      currencyPoints: [currency: ItemId, day: IsoDay, rate: Rate][];
      baseSynced: boolean;
      /** Keyed by the id each day names its currency with; resolved here because joining it per day slows the read. */
      pairs: Record<number, ItemId>;
      items: ItemRow[];
    }[]
  >`
    with l as (
      select realm, name, core_primary, day_zero from leagues
      where realm = ${league.realm} and name = ${league.name}
    )
    select l.core_primary as pivot, to_char(l.day_zero, 'YYYY-MM-DD') as "dayZero",
      (select coalesce(json_agg(json_build_array(ci.item_id, d.day, d.rate)), '[]'::json)
        from items ci
        join item_history h on h.item_row_id = ci.id
        join currencies c on c.id = h.pair_id
        cross join lateral unnest(h.days, h.rates) as d(day, rate)
        where ci.realm = l.realm and ci.league = l.name and ci.item_id in ${sql(Object.values(BASE_CURRENCY_ITEMS))}
          and ci.item_id <> l.core_primary and c.item_id = l.core_primary
          and d.day between l.day_zero and l.day_zero + ${throughDay}::int) as "currencyPoints",
      exists (select 1 from items bi
        where bi.realm = l.realm and bi.league = l.name and bi.item_id = ${base}
          and bi.history_synced_at is not null) as "baseSynced",
      (select coalesce(json_object_agg(c.id, c.item_id), '{}'::json) from currencies c) as pairs,
      (select coalesce(json_agg(json_build_object('itemId', i.item_id, 'name', i.name, 'variant', i.variant, 'image', i.image,
          'days', h.days[w.first:w.last], 'rates', h.rates[w.first:w.last],
          'listings', h.listings[w.first:w.last], 'pairIds', h.pair_ids[w.first:w.last]) order by i.item_id), '[]'::json)
        from stash_items i
        join stash_item_history h on h.stash_item_id = i.id
        -- width_bucket counts the days up to a date by binary search, as a check constraint keeps them ascending.
        cross join lateral (
          select width_bucket(l.day_zero - 1, h.days) + 1 as first,
            width_bucket(l.day_zero + ${throughDay}::int, h.days) as last
        ) w
        where i.realm = l.realm and i.league = l.name and i.type = ${type} and w.first <= w.last) as items
    from l
  `;
  if (row === undefined || row.pivot === null || row.dayZero === null)
    return { kind: "unstarted" };
  const { pivot, dayZero } = row;
  if (base !== pivot && !row.baseSynced) return { kind: "base-unsynced" };

  let lastDay = dayZero;
  const items = row.items.map(
    ({ itemId, name, variant, image, days, rates, listings, pairIds }) => {
      const newestDay = days[days.length - 1];
      if (newestDay > lastDay) lastDay = newestDay;
      return {
        item: { itemId, name, variant, image },
        points: days.map((day, index) => ({
          day,
          rate: rates[index],
          listings: listings[index],
          pair: row.pairs[pairIds[index]],
        })),
      };
    },
  );
  const daily = new Map<ItemId, Map<IsoDay, Rate>>();
  for (const [currency, day, rate] of row.currencyPoints) {
    let rates = daily.get(currency);
    if (rates === undefined) {
      rates = new Map();
      daily.set(currency, rates);
    }
    rates.set(day, rate);
  }

  return {
    kind: "read",
    dayZero,
    lastDay,
    rates: { pivot, daily },
    items,
  };
}
