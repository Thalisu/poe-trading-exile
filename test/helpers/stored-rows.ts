/**
 * Reads back, as the owner, rows no store read exposes (pairs other than the Pivot, row counts, the items table,
 * whole-table snapshots such as a role contract test's owner-side read-back);
 * anything a store read can answer is asserted through the store instead.
 */
import type { Realm } from "@/test/factories/poe-ninja";
import { localDatabase } from "@/test/helpers/local-database";

export type StoredHistoryRow = {
  itemId: string;
  pair: string;
  day: string;
  rate: number;
  volume: number;
};

/** Every stored history row of one League, every item, pair and day, in no particular order. */
export async function storedHistory(league: {
  realm: Realm;
  name: string;
}): Promise<StoredHistoryRow[]> {
  const rows = await localDatabase()<StoredHistoryRow[]>`
    select i.item_id as "itemId", c.item_id as pair, d.day::text as day, d.rate, d.volume
    from item_history h
    join items i on i.id = h.item_row_id
    join currencies c on c.id = h.pair_id
    cross join lateral unnest(h.days, h.rates, h.volumes) as d(day, rate, volume)
    where i.realm = ${league.realm} and i.league = ${league.name}
  `;
  return [...rows];
}

/** How many days of history, one per item and pair, are stored across every Realm and League. */
export async function storedHistoryRowCount(): Promise<number> {
  const [{ rows }] = await localDatabase()<
    { rows: number }[]
  >`select coalesce(sum(cardinality(days)), 0)::int as rows from item_history`;
  return rows;
}

/** The item id of every row of a Realm's `items` table, in no particular order. */
export async function storedItemIds(realm: Realm): Promise<string[]> {
  const rows = await localDatabase()<
    { itemId: string }[]
  >`select item_id as "itemId" from items where realm = ${realm}`;
  return rows.map(({ itemId }) => itemId);
}

/** How many rows each of the given tables holds, keyed by table name. */
export async function storedRowCounts(
  tables: readonly string[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const [row] = await localDatabase()<
      { count: number }[]
    >`select count(*)::int as count from ${localDatabase()(table)}`;
    counts[table] = row.count;
  }
  return counts;
}

/** Every row of each of the given tables as its JSON text, sorted, keyed by table name. */
export async function storedTableRows(
  tables: readonly string[],
): Promise<Record<string, string[]>> {
  const rows: Record<string, string[]> = {};
  for (const table of tables) {
    const found = await localDatabase()<
      { row: string }[]
    >`select to_jsonb(t)::text as row from ${localDatabase()(table)} t`;
    rows[table] = found.map(({ row }) => row).sort();
  }
  return rows;
}
