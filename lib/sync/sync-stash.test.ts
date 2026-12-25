// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  stashOverview,
  type StashHistoryEntry,
  type StashTypeEconomy,
} from "@/test/factories/stash";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutStashHistoryRequest,
  etagFor,
  fakePoeNinjaFetch,
  type ServedRequest,
  cutOff,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedTableRows } from "@/test/helpers/stored-rows";
import {
  readStashItems,
  storedStashHistory,
} from "@/test/helpers/stash-history";
import {
  runExchangeSync,
  runStashSync,
  syncExchangeThenStash,
} from "@/test/helpers/sync-runs";
import { listedItems, itemsAskedFor } from "@/test/helpers/stash-requests";
import { servedLeagues } from "@/test/factories/stash-leagues";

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

test("a run cut short during a Stash pass is resumed by the next run, which requests none of the Stash items the cut run stored and stores the rest", async () => {
  const league = { realm: "poe1", name: "Covens" } as const;
  const lastDay = "2026-12-05";
  const stash = leagueStashEconomy("poe1", STASH_TYPES.poe1);
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const scenario: PoeNinjaScenario = {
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
  };
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [
      cutOff(
        cutStashHistoryRequest({
          league: league.name,
          type: "UniqueMap",
          itemId: "16002",
        }),
      ),
    ],
  });
  await runExchangeSync({ realm: "poe1", fetch, clock });

  await expect(runStashSync({ realm: "poe1", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );
  const storedByCutRun = new Set(
    (await storedStashHistory(league)).map(
      ({ type, itemId }) => `${type} ${itemId}`,
    ),
  );
  const leftByCutRun = Object.entries(stash)
    .flatMap(([type, { histories }]) =>
      Object.keys(histories ?? {}).map((itemId) => `${type} ${itemId}`),
    )
    .filter((item) => !storedByCutRun.has(item));
  expect([...storedByCutRun]).toEqual(
    expect.arrayContaining(["BaseType 22001", "UniqueMap 16001"]),
  );
  expect(leftByCutRun).toEqual(
    expect.arrayContaining([
      "UniqueMap 16002",
      "UniqueMap 16003",
      "UniqueWeapon 1001",
    ]),
  );

  const nextRun = fakePoeNinjaFetch({ scenario, clock });
  await runStashSync({ realm: "poe1", fetch: nextRun.fetch, clock });

  const requestedByNextRun = nextRun.requests.map(({ url }) => {
    const { pathname, searchParams } = new URL(url);
    return `${pathname} ${searchParams.get("type")} ${searchParams.get("id")}`;
  });
  expect(requestedByNextRun.sort()).toEqual(
    leftByCutRun
      .map((item) => `/poe1/api/economy/stash/current/item/history ${item}`)
      .sort(),
  );
  const stored = await storedStashHistory(league);
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, { pair: "chaos", countedFrom: lastDay }).sort(
      byHistoryKey,
    ),
  );
});

test("a second Stash pass cut short is resumed by the next run, which requests none of the Stash items the cut run settled and stores the rest", async () => {
  const league = { realm: "poe1", name: "Covens" } as const;
  const secondPassDay = "2026-12-07";
  const served = (
    stash: Record<string, StashTypeEconomy>,
    { days }: { days: number },
  ): PoeNinjaScenario => ({
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", league.name)],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        [league.name]: leagueEconomy("poe1", REALM_TYPES.poe1, {
          firstDay: "2026-12-03",
          days,
        }),
      },
      stash: { [league.name]: stash },
    },
  });
  const secondStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, {
    days: 5,
    rate: 7,
  });
  const secondScenario = served(secondStash, { days: 5 });

  await syncExchangeThenStash({
    realm: "poe1",
    scenario: served(
      leagueStashEconomy("poe1", STASH_TYPES.poe1, { days: 3, rate: 10 }),
      { days: 3 },
    ),
    at: "2026-12-05T12:00:00Z",
  });
  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: secondScenario,
      at: `${secondPassDay}T12:00:00Z`,
      interruptions: [
        cutOff(
          cutStashHistoryRequest({
            league: league.name,
            type: "UniqueMap",
            itemId: "16002",
          }),
        ),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  // Every item is served a price on the second pass's day, which the first pass could not have stored.
  const settledByCutRun = new Set(
    (await storedStashHistory(league))
      .filter(({ day }) => day === secondPassDay)
      .map(({ type, itemId }) => `${type} ${itemId}`),
  );
  const leftByCutRun = Object.entries(secondStash)
    .flatMap(([type, { histories }]) =>
      Object.keys(histories ?? {}).map((itemId) => `${type} ${itemId}`),
    )
    .filter((item) => !settledByCutRun.has(item));
  expect([...settledByCutRun]).toContain("UniqueMap 16001");
  expect(leftByCutRun).toEqual(
    expect.arrayContaining(["UniqueMap 16002", "UniqueWeapon 1001"]),
  );

  const clock = fakeClock(Date.parse(`${secondPassDay}T13:00:00Z`));
  const nextRun = fakePoeNinjaFetch({ scenario: secondScenario, clock });
  await runStashSync({ realm: "poe1", fetch: nextRun.fetch, clock });

  const requestedByNextRun = nextRun.requests.map(({ url }) => {
    const { pathname, searchParams } = new URL(url);
    return `${pathname} ${searchParams.get("type")} ${searchParams.get("id")}`;
  });
  expect(requestedByNextRun.sort()).toEqual(
    leftByCutRun
      .map((item) => `/poe1/api/economy/stash/current/item/history ${item}`)
      .sort(),
  );
  const stored = await storedStashHistory(league);
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(secondStash, {
      pair: "chaos",
      countedFrom: secondPassDay,
    }).sort(byHistoryKey),
  );
}, 60_000);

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

test("a second Stash pass over a League stores each day of an item once, with the values the second pass was served, and keeps the days it was no longer served", async () => {
  const league = { realm: "poe1", name: "Covens" } as const;
  const type = "UniqueArmour";
  const itemId = "90001";
  const servedWith = (
    history: readonly StashHistoryEntry[],
    { exchangeDays }: { exchangeDays: number },
  ): PoeNinjaScenario => ({
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", league.name)],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        [league.name]: leagueEconomy("poe1", REALM_TYPES.poe1, {
          firstDay: "2026-12-03",
          days: exchangeDays,
        }),
      },
      stash: {
        [league.name]: leagueStashEconomy("poe1", STASH_TYPES.poe1, {
          extraItemsByType: {
            [type]: [{ id: Number(itemId), name: "Kaom's Heart" }],
          },
          historiesByItem: { [itemId]: history },
        }),
      },
    },
  });

  await syncExchangeThenStash({
    realm: league.realm,
    scenario: servedWith(
      [
        { count: 41, value: 12, daysAgo: 2 },
        { count: 43, value: 13, daysAgo: 1 },
        { count: 44, value: 11, daysAgo: 0 },
      ],
      { exchangeDays: 3 },
    ),
    at: "2026-12-05T12:00:00Z",
  });
  await syncExchangeThenStash({
    realm: league.realm,
    scenario: servedWith(
      [
        { count: 43, value: 13, daysAgo: 3 },
        { count: 58, value: 10, daysAgo: 2 },
        { count: 61, value: 9, daysAgo: 1 },
        { count: 37, value: 9.5, daysAgo: 0 },
      ],
      { exchangeDays: 5 },
    ),
    at: "2026-12-07T18:00:00Z",
  });

  const stored = (await storedStashHistory(league)).filter(
    (row) => row.type === type && row.itemId === itemId,
  );
  const item = { type, itemId, pair: "chaos" };
  expect(stored.sort(byHistoryKey)).toEqual([
    { ...item, day: "2026-12-03", rate: 12, listings: 41 },
    { ...item, day: "2026-12-04", rate: 13, listings: 43 },
    { ...item, day: "2026-12-05", rate: 10, listings: 58 },
    { ...item, day: "2026-12-06", rate: 9, listings: 61 },
    { ...item, day: "2026-12-07", rate: 9.5, listings: 37 },
  ]);
});

test("a second Stash pass requests no history for an item poe.ninja no longer lists and leaves it out of the pass's total, and a later pass that lists the item again requests its history again", async () => {
  const league = { realm: "poe1", name: "Covens" } as const;
  const type = "UniqueArmour";
  const withoutItem = leagueStashEconomy("poe1", STASH_TYPES.poe1);
  const withItem = leagueStashEconomy("poe1", STASH_TYPES.poe1, {
    extraItemsByType: { [type]: [{ id: 90001, name: "Kaom's Heart" }] },
  });
  const runPass = (
    stash: Record<string, StashTypeEconomy>,
    { lastDay, exchangeDays }: { lastDay: string; exchangeDays: number },
  ) =>
    syncExchangeThenStash({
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
              days: exchangeDays,
            }),
          },
          stash: { [league.name]: stash },
        },
      },
      at: `${lastDay}T12:00:00Z`,
    });

  await runPass(withItem, { lastDay: "2026-12-05", exchangeDays: 3 });

  const secondPass = await runPass(withoutItem, {
    lastDay: "2026-12-07",
    exchangeDays: 5,
  });
  const { stash_passes: passes } = await storedTableRows(["stash_passes"]);
  expect({
    askedFor: itemsAskedFor(secondPass),
    totals: passes.map((row) => JSON.parse(row).total),
  }).toEqual({
    askedFor: listedItems(withoutItem),
    totals: [listedItems(withoutItem).length],
  });

  const thirdPass = await runPass(withItem, {
    lastDay: "2026-12-09",
    exchangeDays: 7,
  });
  expect(itemsAskedFor(thirdPass)).toEqual(listedItems(withItem));
}, 60_000);

test("a second Stash pass sends each stash type's overview request with the etag the first pass was served for it, and requests the history of every item of the types answered unchanged", async () => {
  const league = "Covens";
  const poe1 = servedLeagues("poe1", { current: [league] });
  const runPass = (at: string) =>
    syncExchangeThenStash({
      realm: "poe1",
      scenario: { poe1 },
      at,
      etags: true,
    });
  const overviewRequests = (requests: readonly ServedRequest[]) =>
    requests
      .filter(({ url }) =>
        new URL(url).pathname.endsWith("/stash/current/item/overview"),
      )
      .map(({ url, ifNoneMatch }) => ({
        type: new URL(url).searchParams.get("type"),
        url,
        ifNoneMatch,
      }));

  const firstPass = await runPass("2026-12-05T12:00:00Z");
  const secondPass = await runPass("2026-12-07T12:00:00Z");

  const servedEtags = new Map(
    overviewRequests(firstPass).map(({ type, url }) => [type, etagFor(url)]),
  );
  const sentEtags = overviewRequests(secondPass).map(
    ({ type, ifNoneMatch }) => ({ type, ifNoneMatch }),
  );
  expect(sentEtags).toHaveLength(STASH_TYPES.poe1.length);
  expect(sentEtags).toEqual(
    expect.arrayContaining(
      STASH_TYPES.poe1.map((type) => ({
        type,
        ifNoneMatch: servedEtags.get(type),
      })),
    ),
  );
  expect(itemsAskedFor(secondPass)).toEqual(
    listedItems(poe1.stash?.[league] ?? {}),
  );
}, 60_000);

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
