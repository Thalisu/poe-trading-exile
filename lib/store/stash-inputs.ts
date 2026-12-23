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

const MS_PER_DAY = 86_400_000;

type ItemRow = {
  itemId: StashItemId;
  name: string;
  variant: StashVariant | null;
  image: ImagePath | null;
  /** Packed as arrays because a type can hold thousands of items over a long Window; days count from Day 0. */
  points: [day: number, rate: Rate, listings: ListingCount, pair: ItemId][];
};

/** One row for the whole League and type, on the model of `queryRankingInputs`. */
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
      currencyPoints: [currency: ItemId, day: number, rate: Rate][];
      baseSynced: boolean;
      items: ItemRow[];
    }[]
  >`
    with l as (
      select realm, name, core_primary, day_zero from leagues
      where realm = ${league.realm} and name = ${league.name}
    )
    select l.core_primary as pivot, to_char(l.day_zero, 'YYYY-MM-DD') as "dayZero",
      (select coalesce(json_agg(json_build_array(c.item_id, c.day - l.day_zero, c.rate)), '[]'::json)
        from item_history c
        where c.realm = l.realm and c.league = l.name and c.item_id in ${sql(Object.values(BASE_CURRENCY_ITEMS))}
          and c.item_id <> l.core_primary and c.pair = l.core_primary
          and c.day between l.day_zero and l.day_zero + ${throughDay}::int) as "currencyPoints",
      exists (select 1 from items bi
        where bi.realm = l.realm and bi.league = l.name and bi.item_id = ${base}
          and bi.history_synced_at is not null) as "baseSynced",
      (select coalesce(json_agg(json_build_object('itemId', i.item_id, 'name', i.name, 'variant', i.variant, 'image', i.image, 'points', p.points) order by i.item_id), '[]'::json)
        from stash_items i
        cross join lateral (
          select json_agg(json_build_array(h.day - l.day_zero, h.rate, h.listings, h.pair) order by h.day) as points
          from stash_item_history h
          where h.realm = i.realm and h.league = i.league and h.type = i.type and h.item_id = i.item_id
            and h.day between l.day_zero and l.day_zero + ${throughDay}::int
        ) p
        where i.realm = l.realm and i.league = l.name and i.type = ${type} and p.points is not null) as items
    from l
  `;
  if (row === undefined || row.pivot === null || row.dayZero === null)
    return { kind: "unstarted" };
  const { pivot, dayZero } = row;
  if (base !== pivot && !row.baseSynced) return { kind: "base-unsynced" };

  const dayZeroMs = Date.parse(dayZero);
  const days = new Map<number, IsoDay>();
  const isoDayOf = (offset: number): IsoDay => {
    let day = days.get(offset);
    if (day === undefined) {
      day = new Date(dayZeroMs + offset * MS_PER_DAY)
        .toISOString()
        .slice(0, 10) as IsoDay;
      days.set(offset, day);
    }
    return day;
  };

  let lastOffset = 0;
  const items = row.items.map(({ itemId, name, variant, image, points }) => ({
    item: { itemId, name, variant, image },
    points: points.map(([offset, rate, listings, pair]) => {
      lastOffset = Math.max(lastOffset, offset);
      return { day: isoDayOf(offset), rate, listings, pair };
    }),
  }));
  const daily = new Map<ItemId, Map<IsoDay, Rate>>();
  for (const [currency, offset, rate] of row.currencyPoints) {
    let rates = daily.get(currency);
    if (rates === undefined) {
      rates = new Map();
      daily.set(currency, rates);
    }
    rates.set(isoDayOf(offset), rate);
  }

  return {
    kind: "read",
    dayZero,
    lastDay: isoDayOf(lastOffset),
    rates: { pivot, daily },
    items,
  };
}
