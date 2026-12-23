// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { indexStateSchema } from "@/lib/poe-ninja/schemas";
import {
  stashHistorySchema,
  stashOverviewSchema,
} from "@/lib/poe-ninja/stash-schemas";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import { indexStateLeague, stashOverview } from "@/test/factories/poe-ninja";
import { pricedDay } from "@/test/factories/priced-day";
import { byHistoryKey } from "@/test/factories/served-history";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a Stash item's day recorded again against another currency replaces the day, so no day of an item is ever held against two currencies", async () => {
  const realm = "poe2";
  const type = "UniqueWeapons";
  const { exalted, divine } = BASE_CURRENCY_ITEMS;
  const at = new Date("2026-12-05T12:00:00Z");
  const {
    economyLeagues: [{ name }],
  } = indexStateSchema.parse({
    economyLeagues: [indexStateLeague(realm, "Runes of Aldur")],
    oldEconomyLeagues: [],
  });
  const league = { realm, name } as const;
  const overview = stashOverviewSchema({ realm }).parse(
    stashOverview(
      realm,
      [
        { id: 1001, name: "Switched Bow" },
        { id: 1002, name: "Other Bow" },
      ],
      { poe2PricedIn: "divine" },
    ),
  );
  const [switched, other] = overview.items;
  const history = stashHistorySchema({ countedFrom: pricedDay("2026-12-05") });
  const [older, newerInExalted] = history.parse([
    { count: 20, value: 800, daysAgo: 1 },
    { count: 21, value: 820, daysAgo: 0 },
  ]);
  const [newerInDivine] = history.parse([{ count: 34, value: 2, daysAgo: 0 }]);
  const [otherNewer] = history.parse([{ count: 7, value: 410, daysAgo: 0 }]);

  const leagueStore = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await leagueStore.recordListing({
      realm,
      leagues: [{ name, standing: "current" }],
      etag: null,
    });
    await store.beginStashPass({
      league,
      listings: [
        { type, answer: { kind: "fresh", value: overview, etag: null } },
      ],
      at,
    });
    await store.recordStashItem({
      league,
      type,
      itemId: switched.itemId,
      answer: {
        kind: "fresh",
        value: [
          { ...older, pair: exalted },
          { ...newerInExalted, pair: exalted },
        ],
        etag: null,
      },
      at,
    });
    await store.recordStashItem({
      league,
      type,
      itemId: other.itemId,
      answer: {
        kind: "fresh",
        value: [{ ...otherNewer, pair: exalted }],
        etag: null,
      },
      at,
    });
    await store.recordStashItem({
      league,
      type,
      itemId: switched.itemId,
      answer: {
        kind: "fresh",
        value: [
          { ...older, pair: exalted },
          { ...newerInDivine, pair: divine },
        ],
        etag: null,
      },
      at,
    });
  } finally {
    await store.close();
    await leagueStore.close();
  }

  const stored = await storedStashHistory(league);
  expect(stored.sort(byHistoryKey)).toEqual(
    [
      {
        type,
        itemId: "1001",
        pair: "exalted",
        day: "2026-12-04",
        rate: 800,
        listings: 20,
      },
      {
        type,
        itemId: "1001",
        pair: "divine",
        day: "2026-12-05",
        rate: 2,
        listings: 34,
      },
      {
        type,
        itemId: "1002",
        pair: "exalted",
        day: "2026-12-05",
        rate: 410,
        listings: 7,
      },
    ].sort(byHistoryKey),
  );
});
