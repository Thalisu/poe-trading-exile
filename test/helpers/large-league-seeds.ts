/**
 * Leagues large enough to time a store read against, written straight to the local database in SQL: syncing that much
 * history from a poe.ninja scenario would outlast the tests' timeouts.
 */
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { type EconomyType, REALM_TYPES } from "@/lib/economy/realms";
import { recordCurrencies } from "@/lib/store/currencies";
import { localDatabase } from "@/test/helpers/local-database";

type PricedItem = { item_id: string; pair: string; rate_offset: number };

function oneTo(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

/**
 * Stores, for every League's row of each listed item, 100 days of history from 2026-01-01 against its pair, the rate on
 * day `d` being `1 + rate_offset + d`.
 */
async function seedHundredDaysOfHistory(priced: PricedItem[]): Promise<void> {
  const { divine, chaos } = BASE_CURRENCY_ITEMS;
  await localDatabase().begin(async (tx) => {
    await recordCurrencies(tx, [divine, chaos]);
    await tx`
      insert into item_history (item_row_id, pair_id, days, rates, volumes)
      select i.id, c.id, array_agg(date '2026-01-01' + d order by d), array_agg(1 + p.rate_offset + d order by d), array_agg(10 order by d)
      from jsonb_to_recordset(${tx.json(priced)}) as p(item_id text, pair text, rate_offset int)
      join items i on i.item_id = p.item_id
      join currencies c on c.item_id = p.pair,
        generate_series(0, 99) as d
      group by i.id, c.id
    `;
  });
}

/**
 * Seeds League Covens (Core pair divine/chaos, Day 0 2026-01-01) with the synced items 'divine' and 'item-1'..'item-300'
 * plus `alsoPricedInDivine`, all of `type`; every item but 'divine' gets 100 days of history in pair 'divine'.
 */
export async function seedCovensOf300Items({
  type,
  alsoPricedInDivine,
}: {
  type: EconomyType;
  alsoPricedInDivine: string[];
}): Promise<void> {
  const sql = localDatabase();
  await sql`
    insert into leagues (realm, name, standing, core_primary, core_secondary, day_zero)
    values ('poe1', 'Covens', 'current', 'divine', 'chaos', '2026-01-01')
  `;
  await sql`
    insert into items (realm, league, item_id, details_id, type, name, history_synced_at)
    select 'poe1', 'Covens', item_id, item_id, ${type}, item_id, now()
    from (
      select 'divine' as item_id
      union all
      select 'item-' || n from generate_series(1, 300) as n
      union all
      select unnest(${alsoPricedInDivine}::text[])
    ) as seeded
  `;
  await seedHundredDaysOfHistory([
    ...oneTo(300).map((n) => ({
      item_id: `item-${n}`,
      pair: "divine",
      rate_offset: n,
    })),
    ...alsoPricedInDivine.map((item_id) => ({
      item_id,
      pair: "divine",
      rate_offset: 0,
    })),
  ]);
}

/**
 * Seeds 'League 1'..'League 20' in poe1 (Core pair divine/chaos, Day 0 2026-01-01), each with the synced items
 * 'item-1'..'item-500' and 100 days of history for every item in pairs 'divine' and 'chaos', then analyzes them.
 */
export async function seedTwentyLeaguesOf500Items(): Promise<void> {
  const [type] = REALM_TYPES.poe1;
  const sql = localDatabase();
  await sql`
    insert into leagues (realm, name, standing, core_primary, core_secondary, day_zero)
    select 'poe1', 'League ' || l, 'current', 'divine', 'chaos', '2026-01-01'
    from generate_series(1, 20) as l
  `;
  await sql`
    insert into items (realm, league, item_id, details_id, type, name, history_synced_at)
    select 'poe1', 'League ' || l, 'item-' || n, 'item-' || n, ${type}, 'item-' || n, now()
    from generate_series(1, 20) as l, generate_series(1, 500) as n
  `;
  await seedHundredDaysOfHistory(
    oneTo(500).flatMap((n) =>
      ["divine", "chaos"].map((pair) => ({
        item_id: `item-${n}`,
        pair,
        rate_offset: n,
      })),
    ),
  );
  await sql`analyze items, item_history`;
}

/**
 * Seeds League Covens (Core pair divine/chaos, Day 0 2026-01-01) with 5,000 synced items of `largeType`, each with 100
 * days of history in pairs 'divine' and 'chaos' (one million days), and the synced items 'ranked-1'..'ranked-5' of
 * `smallType` with 100 days of history in pair 'divine', then analyzes them.
 */
export async function seedCovensWithOneLargeAndOneSmallType({
  largeType,
  smallType,
}: {
  largeType: EconomyType;
  smallType: EconomyType;
}): Promise<void> {
  const sql = localDatabase();
  await sql`
    insert into leagues (realm, name, standing, core_primary, core_secondary, day_zero)
    values ('poe1', 'Covens', 'current', 'divine', 'chaos', '2026-01-01')
  `;
  await sql`
    insert into items (realm, league, item_id, details_id, type, name, history_synced_at)
    select 'poe1', 'Covens', 'large-' || n, 'large-' || n, ${largeType}, 'large-' || n, now()
    from generate_series(1, 5000) as n
    union all
    select 'poe1', 'Covens', 'ranked-' || n, 'ranked-' || n, ${smallType}, 'ranked-' || n, now()
    from generate_series(1, 5) as n
  `;
  await seedHundredDaysOfHistory([
    ...oneTo(5000).flatMap((n) =>
      ["divine", "chaos"].map((pair) => ({
        item_id: `large-${n}`,
        pair,
        rate_offset: n,
      })),
    ),
    ...oneTo(5).map((n) => ({
      item_id: `ranked-${n}`,
      pair: "divine",
      rate_offset: n,
    })),
  ]);
  await sql`analyze items, item_history`;
}
