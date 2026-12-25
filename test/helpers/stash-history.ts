import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { STASH_TYPES, type StashType } from "@/lib/economy/realms";
import { leagueDay, type LeagueRef } from "@/lib/economy/types";
import { connectReader } from "@/lib/store/league-reader";
import type { Realm } from "@/test/factories/poe-ninja";
import { localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

export type StoredStashHistoryRow = {
  type: string;
  itemId: string;
  pair: string;
  day: string;
  rate: number;
  listings: number;
};

/** The currency each Realm's Leagues are priced against, the one Base the site reads them in without converting. */
const PIVOT = {
  poe1: BASE_CURRENCY_ITEMS.chaos,
  poe2: BASE_CURRENCY_ITEMS.divine,
} as const;

/** Past the last day of any served scenario, so the read leaves no stored day out. */
const EVERY_DAY = leagueDay(10_000);

/** One stash type's items of a League as the site reads them from its Day 0 on; throws when the site cannot read the League. */
export async function readStashItems(
  league: { realm: Realm; name: string },
  type: StashType,
) {
  // The local database runs with extra_float_digits = 0, which cuts float8 to 15 significant digits on read.
  const reader = connectReader({
    databaseUrl: `${localSupabaseDatabaseUrl}?extra_float_digits=3`,
  });
  try {
    const inputs = await reader.stashInputs({
      league: league as LeagueRef,
      type,
      throughDay: EVERY_DAY,
      base: PIVOT[league.realm],
    });
    if (inputs.kind !== "read")
      throw new Error(`expected ${league.name} to read, got ${inputs.kind}`);
    return inputs.items;
  } finally {
    await reader.close();
  }
}

/**
 * Every stash history row the site reads back for one League from its Day 0 on, every type, item and day, in no
 * particular order; throws when the site cannot read the League.
 */
export async function storedStashHistory(league: {
  realm: Realm;
  name: string;
}): Promise<StoredStashHistoryRow[]> {
  const rows: StoredStashHistoryRow[] = [];
  for (const type of STASH_TYPES[league.realm]) {
    for (const { item, points } of await readStashItems(league, type)) {
      for (const point of points)
        rows.push({ type, itemId: item.itemId, ...point });
    }
  }
  return rows;
}
