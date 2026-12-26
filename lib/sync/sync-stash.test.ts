// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { leagueStashEconomy, stashOverview } from "@/test/factories/stash";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import {
  readStashItems,
  storedStashHistory,
} from "@/test/helpers/stash-history";
import { runStashSync, syncExchangeThenStash } from "@/test/helpers/sync-runs";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test.each<{ realm: Realm; pair: string; current: string; ended: string }>([
  { realm: "poe1", pair: "chaos", current: "Covens", ended: "Mirage" },
  {
    realm: "poe2",
    pair: "divine",
    current: "Runes of Aldur",
    ended: "Rise of the Abyssal",
  },
])(
  "a run stores the history of every Stash item of every type of the $realm stash list, from the first day poe.ninja serves, each day with its rate and its listing count",
  async ({ realm, pair, current, ended }) => {
    const currentStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      days: 16,
      rate: 10,
    });
    const endedStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      days: 20,
      rate: 7,
    });
    const scenario: PoeNinjaScenario = {
      [realm]: {
        indexState: {
          economyLeagues: [indexStateLeague(realm, current)],
          oldEconomyLeagues: [indexStateLeague(realm, ended)],
          buildLeagues: [],
        },
        economies: {
          [current]: leagueEconomy(realm, REALM_TYPES[realm], {
            firstDay: "2026-11-20",
            days: 16,
          }),
          [ended]: leagueEconomy(realm, REALM_TYPES[realm], {
            firstDay: "2026-06-01",
            days: 20,
          }),
        },
        stash: { [current]: currentStash, [ended]: endedStash },
      },
    };

    await syncExchangeThenStash({
      realm,
      scenario,
      at: "2026-12-05T12:00:00Z",
    });

    const storedCurrent = await storedStashHistory({ realm, name: current });
    const storedEnded = await storedStashHistory({ realm, name: ended });
    expect(storedCurrent.sort(byHistoryKey)).toEqual(
      servedStashHistory(currentStash, {
        pair,
        countedFrom: "2026-12-05",
      }).sort(byHistoryKey),
    );
    expect(storedEnded.sort(byHistoryKey)).toEqual(
      servedStashHistory(endedStash, {
        pair,
        countedFrom: "2026-06-20",
      }).sort(byHistoryKey),
    );
  },
);

test("two variants of one name are stored as two Stash items, each with its own variant and its own history", async () => {
  const league = { realm: "poe1", name: "Covens" } as const;
  const name = "Kaom's Heart";
  const stash = leagueStashEconomy("poe1", STASH_TYPES.poe1, {
    extraItemsByType: {
      UniqueArmour: [
        { id: 90001, name, baseType: "Glorious Plate" },
        { id: 90002, name, baseType: "Glorious Plate", links: 6 },
      ],
    },
    historiesByItem: {
      90001: [
        { count: 41, value: 12, daysAgo: 2 },
        { count: 43, value: 13, daysAgo: 1 },
        { count: 44, value: 11, daysAgo: 0 },
      ],
      90002: [
        { count: 5, value: 900, daysAgo: 1 },
        { count: 7, value: 950, daysAgo: 0 },
      ],
    },
  });

  await syncExchangeThenStash({
    realm: league.realm,
    scenario: {
      poe1: {
        indexState: {
          economyLeagues: [indexStateLeague("poe1", league.name)],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: {
          [league.name]: leagueEconomy("poe1", REALM_TYPES.poe1, {
            firstDay: "2026-12-03",
            days: 3,
          }),
        },
        stash: { [league.name]: stash },
      },
    },
    at: "2026-12-05T12:00:00Z",
  });

  const hearts = (await readStashItems(league, "UniqueArmour"))
    .filter(({ item }) => item.name === name)
    .sort((a, b) => a.item.itemId.localeCompare(b.item.itemId))
    .map(({ item, points }) => ({
      variant: item.variant,
      history: points.map(({ pair, day, rate, listings }) => ({
        pair,
        day,
        rate,
        listings,
      })),
    }));
  expect(hearts).toEqual([
    {
      variant: null,
      history: [
        { pair: "chaos", day: "2026-12-03", rate: 12, listings: 41 },
        { pair: "chaos", day: "2026-12-04", rate: 13, listings: 43 },
        { pair: "chaos", day: "2026-12-05", rate: 11, listings: 44 },
      ],
    },
    {
      variant: "6 links",
      history: [
        { pair: "chaos", day: "2026-12-04", rate: 900, listings: 5 },
        { pair: "chaos", day: "2026-12-05", rate: 950, listings: 7 },
      ],
    },
  ]);
});

test("an ended League whose every Stash overview lists no item begins no Stash pass and reads as unread, and the next run asks for its overviews again", async () => {
  const league = { realm: "poe1", name: "Mirage" } as const;
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [],
        oldEconomyLeagues: [indexStateLeague("poe1", league.name)],
        buildLeagues: [],
      },
      economies: {
        [league.name]: leagueEconomy("poe1", REALM_TYPES.poe1, {
          firstDay: "2026-12-03",
          days: 3,
        }),
      },
      stash: {
        [league.name]: Object.fromEntries(
          STASH_TYPES.poe1.map((type) => [
            type,
            { overview: stashOverview("poe1", []) },
          ]),
        ),
      },
    },
  };

  await syncExchangeThenStash({
    realm: "poe1",
    scenario,
    at: "2026-12-05T12:00:00Z",
    etags: true,
  });

  const stashStore = connectStashStore({
    databaseUrl: localSupabaseDatabaseUrl,
  });
  const reader = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const states = await stashStore.stashStates({ realms: ["poe1"] });
    expect(
      states.map(({ league: { name }, pass }) => ({ name, pass })),
    ).toEqual([{ name: league.name, pass: { kind: "unstarted" } }]);
    const { leagues } = await readSyncStatus({
      reader,
      clock: fakeClock(Date.parse("2026-12-05T13:00:00Z")),
      realm: "poe1",
      market: "stash",
    });
    expect(leagues).toMatchObject({
      kind: "some",
      leagues: [{ league: league.name, stash: { kind: "unread" } }],
    });
  } finally {
    await stashStore.close();
    await reader.close();
  }

  const clock = fakeClock(Date.parse("2026-12-05T18:00:00Z"));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario,
    clock,
    etags: true,
  });
  await runStashSync({ realm: "poe1", fetch, clock });

  const asked = requests.map(({ url, ifNoneMatch }) => {
    const { pathname, searchParams } = new URL(url);
    return {
      pathname,
      league: searchParams.get("league"),
      type: searchParams.get("type"),
      ifNoneMatch,
    };
  });
  expect(asked).toHaveLength(STASH_TYPES.poe1.length);
  expect(asked).toEqual(
    expect.arrayContaining(
      STASH_TYPES.poe1.map((type) => ({
        pathname: "/poe1/api/economy/stash/current/item/overview",
        league: league.name,
        type,
        ifNoneMatch: null,
      })),
    ),
  );
});
