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
import { indexStateLeague } from "@/test/factories/poe-ninja";
import { stashOverview } from "@/test/factories/stash";
import { pricedDay } from "@/test/factories/priced-day";
import { byHistoryKey } from "@/test/factories/served-history";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { connectReader } from "@/lib/store/league-reader";
import { leagueDay, type LeagueRef } from "@/lib/economy/types";
import { type StashType } from "@/lib/economy/realms";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

/** The days the site reads back for one League's stash type, Day 0 on, one row per stored point. */
async function readDays(league: LeagueRef, type: StashType) {
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const inputs = await reader.stashInputs({
      league,
      type,
      throughDay: leagueDay(2),
      base: BASE_CURRENCY_ITEMS.divine,
    });
    if (inputs.kind !== "read")
      throw new Error(`expected ${league.name} to read, got ${inputs.kind}`);
    return inputs.items.flatMap(({ item, points }) =>
      points.map((point) => ({ itemId: item.itemId, ...point })),
    );
  } finally {
    await reader.close();
  }
}

/** Gives `league` its Day 0, without which the site reads nothing of it. */
function startLeague(
  leagueStore: ReturnType<typeof connectStore>,
  league: LeagueRef,
) {
  const { divine, chaos } = BASE_CURRENCY_ITEMS;
  return leagueStore.recordDayZero({
    league,
    corePair: { primary: divine, secondary: chaos },
    dayZero: pricedDay("2026-12-03"),
  });
}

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
    await startLeague(leagueStore, league);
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

  const stored = await readDays(league, type);
  expect(stored.sort(byHistoryKey)).toEqual(
    [
      {
        itemId: "1001",
        pair: "exalted",
        day: "2026-12-04",
        rate: 800,
        listings: 20,
      },
      {
        itemId: "1001",
        pair: "divine",
        day: "2026-12-05",
        rate: 2,
        listings: 34,
      },
      {
        itemId: "1002",
        pair: "exalted",
        day: "2026-12-05",
        rate: 410,
        listings: 7,
      },
    ].sort(byHistoryKey),
  );
});

test("a Stash item's fresh history recorded again stores each day once, with its latest rate and listings", async () => {
  const realm = "poe2";
  const type = "UniqueWeapons";
  const pair = BASE_CURRENCY_ITEMS.exalted;
  const at = new Date("2026-12-05T12:00:00Z");
  const {
    economyLeagues: [{ name }],
  } = indexStateSchema.parse({
    economyLeagues: [indexStateLeague(realm, "Runes of Aldur")],
    oldEconomyLeagues: [],
  });
  const league = { realm, name } as const;
  const overview = stashOverviewSchema({ realm }).parse(
    stashOverview(realm, [{ id: 1001, name: "Steady Bow" }]),
  );
  const [{ itemId }] = overview.items;
  const history = stashHistorySchema({ countedFrom: pricedDay("2026-12-05") });
  const firstAnswer = history.parse([
    { count: 20, value: 800.25, daysAgo: 2 },
    { count: 21, value: 820.5, daysAgo: 1 },
    { count: 22, value: 840.75, daysAgo: 0 },
  ]);
  const secondAnswer = history.parse([
    { count: 20, value: 800.25, daysAgo: 2 },
    { count: 21, value: 825.5, daysAgo: 1 },
    { count: 30, value: 840.75, daysAgo: 0 },
  ]);

  const leagueStore = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  const record = (points: typeof firstAnswer) =>
    store.recordStashItem({
      league,
      type,
      itemId,
      answer: {
        kind: "fresh",
        value: points.map((point) => ({ ...point, pair })),
        etag: null,
      },
      at,
    });
  try {
    await leagueStore.recordListing({
      realm,
      leagues: [{ name, standing: "current" }],
      etag: null,
    });
    await startLeague(leagueStore, league);
    await store.beginStashPass({
      league,
      listings: [
        { type, answer: { kind: "fresh", value: overview, etag: null } },
      ],
      at,
    });
    await record(firstAnswer);
    await record(secondAnswer);
  } finally {
    await store.close();
    await leagueStore.close();
  }

  const stored = await readDays(league, type);
  expect(
    stored
      .sort(byHistoryKey)
      .map(({ day, rate, listings }) => ({ day, rate, listings })),
  ).toEqual([
    { day: "2026-12-03", rate: 800.25, listings: 20 },
    { day: "2026-12-04", rate: 825.5, listings: 21 },
    { day: "2026-12-05", rate: 840.75, listings: 30 },
  ]);
});
