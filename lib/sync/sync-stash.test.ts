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
  type Interruption,
  type ServedRequest,
  cutOff,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import {
  storedStashHistory,
  storedStashItems,
  storedTableRows,
} from "@/test/helpers/stored-rows";
import {
  runExchangeSync,
  runStashSyncOver,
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

  const history = (await storedStashHistory(league)).sort(byHistoryKey);
  const hearts = (await storedStashItems(league))
    .filter((item) => item.name === name)
    .sort((a, b) => a.itemId.localeCompare(b.itemId))
    .map(({ type, itemId, variant }) => ({
      type,
      variant,
      history: history
        .filter((row) => row.type === type && row.itemId === itemId)
        .map(({ pair, day, rate, listings }) => ({
          pair,
          day,
          rate,
          listings,
        })),
    }));
  expect(hearts).toEqual([
    {
      type: "UniqueArmour",
      variant: null,
      history: [
        { pair: "chaos", day: "2026-12-03", rate: 12, listings: 41 },
        { pair: "chaos", day: "2026-12-04", rate: 13, listings: 43 },
        { pair: "chaos", day: "2026-12-05", rate: 11, listings: 44 },
      ],
    },
    {
      type: "UniqueArmour",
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

test("a League that has never finished a Stash pass gets its pass before a League that has finished one starts another, and current Leagues get theirs before ended ones", async () => {
  await syncExchangeThenStash({
    realm: "poe1",
    scenario: { poe1: servedLeagues("poe1", { current: ["Keepers"] }) },
    at: "2026-12-01T12:00:00Z",
  });
  await syncExchangeThenStash({
    realm: "poe1",
    scenario: {
      poe1: servedLeagues("poe1", { current: ["Covens", "Keepers"] }),
    },
    at: "2026-12-02T12:00:00Z",
  });
  const poe2 = servedLeagues("poe2", { current: ["Runes of Aldur"] });
  await expect(
    syncExchangeThenStash({
      realm: "poe2",
      scenario: { poe2 },
      at: "2026-12-02T18:00:00Z",
      interruptions: [
        cutStashHistoryRequest({
          league: "Runes of Aldur",
          type: STASH_TYPES.poe2[0],
          itemId: "1001",
        }),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario: {
      poe1: servedLeagues("poe1", {
        current: ["Covens", "Keepers", "Settlers"],
        ended: ["Affliction"],
      }),
      poe2,
    },
    clock,
  });
  await runExchangeSync({ realm: "poe1", fetch, clock });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  const requestsBeforeStash = requests.length;
  await runStashSyncOver({ realms: ["poe1", "poe2"], fetch, clock });

  const leaguesByFirstRequest = new Set(
    requests
      .slice(requestsBeforeStash)
      .map(({ url }) => new URL(url).searchParams.get("league")),
  );
  expect([...leaguesByFirstRequest]).toEqual([
    "Runes of Aldur",
    "Settlers",
    "Keepers",
    "Covens",
    "Affliction",
  ]);
}, 60_000);

test("a League resuming a later Stash pass takes its turn after a League that never finished one", async () => {
  await syncExchangeThenStash({
    realm: "poe1",
    scenario: { poe1: servedLeagues("poe1", { current: ["Covens"] }) },
    at: "2026-12-01T12:00:00Z",
  });
  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: { poe1: servedLeagues("poe1", { current: ["Covens"] }) },
      at: "2026-12-03T12:00:00Z",
      interruptions: [
        cutOff(
          cutStashHistoryRequest({
            league: "Covens",
            type: "UniqueMap",
            itemId: "16002",
          }),
        ),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const clock = fakeClock(Date.parse("2026-12-03T13:00:00Z"));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario: {
      poe1: servedLeagues("poe1", { current: ["Covens", "Settlers"] }),
    },
    clock,
  });
  await runExchangeSync({ realm: "poe1", fetch, clock });
  const requestsBeforeStash = requests.length;
  await runStashSync({ realm: "poe1", fetch, clock });

  const leaguesByFirstRequest = new Set(
    requests
      .slice(requestsBeforeStash)
      .map(({ url }) => new URL(url).searchParams.get("league")),
  );
  expect([...leaguesByFirstRequest]).toEqual(["Settlers", "Covens"]);
}, 60_000);

test("an ended League whose Stash pass is complete is never requested again, while one whose pass was still running when the League ended finishes it", async () => {
  const finished = { realm: "poe1", name: "Affliction" } as const;
  const cut = { realm: "poe1", name: "Mirage" } as const;
  const lastDay = "2026-12-05";
  const finishedStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, {
    rate: 10,
  });
  const finishedStashServedLater = leagueStashEconomy(
    "poe1",
    STASH_TYPES.poe1,
    { rate: 7 },
  );
  const cutStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, { rate: 20 });

  const served = (
    standing: "current" | "ended",
    stashOfFinished: Record<string, StashTypeEconomy>,
  ): PoeNinjaScenario => {
    const listed = [finished, cut].map(({ name }) =>
      indexStateLeague("poe1", name),
    );
    const economy = leagueEconomy("poe1", REALM_TYPES.poe1, {
      firstDay: "2026-12-03",
      days: 3,
    });
    return {
      poe1: {
        indexState: {
          economyLeagues: standing === "current" ? listed : [],
          oldEconomyLeagues: standing === "ended" ? listed : [],
          buildLeagues: [],
        },
        economies: { [finished.name]: economy, [cut.name]: economy },
        stash: { [finished.name]: stashOfFinished, [cut.name]: cutStash },
      },
    };
  };
  const stashRequests = (requests: readonly ServedRequest[]) =>
    requests
      .map(({ url }) => new URL(url))
      .filter(({ pathname }) => pathname.includes("/stash/"))
      .map(
        ({ pathname, searchParams }) =>
          `${pathname} ${searchParams.get("league")} ${searchParams.get("type")} ${searchParams.get("id")}`,
      )
      .sort();

  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: served("current", finishedStash),
      at: `${lastDay}T12:00:00Z`,
      interruptions: [
        cutOff(
          cutStashHistoryRequest({
            league: cut.name,
            type: "UniqueMap",
            itemId: "16002",
          }),
        ),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const finishedHistory = servedStashHistory(finishedStash, {
    pair: "chaos",
    countedFrom: lastDay,
  }).sort(byHistoryKey);
  expect((await storedStashHistory(finished)).sort(byHistoryKey)).toEqual(
    finishedHistory,
  );
  const storedByCutRun = new Set(
    (await storedStashHistory(cut)).map(
      ({ type, itemId }) => `${type} ${itemId}`,
    ),
  );
  const leftByCutRun = Object.entries(cutStash)
    .flatMap(([type, { histories }]) =>
      Object.keys(histories ?? {}).map((itemId) => `${type} ${itemId}`),
    )
    .filter((item) => !storedByCutRun.has(item));
  expect([...storedByCutRun]).toContain("UniqueMap 16001");
  expect(leftByCutRun).toEqual(
    expect.arrayContaining(["UniqueMap 16002", "UniqueWeapon 1001"]),
  );

  const laterRun = await syncExchangeThenStash({
    realm: "poe1",
    scenario: served("ended", finishedStashServedLater),
    at: "2026-12-09T12:00:00Z",
  });

  expect(stashRequests(laterRun)).toEqual(
    leftByCutRun
      .map(
        (item) =>
          `/poe1/api/economy/stash/current/item/history ${cut.name} ${item}`,
      )
      .sort(),
  );
  expect((await storedStashHistory(finished)).sort(byHistoryKey)).toEqual(
    finishedHistory,
  );
  expect((await storedStashHistory(cut)).sort(byHistoryKey)).toEqual(
    servedStashHistory(cutStash, {
      pair: "chaos",
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );

  const lastRun = await syncExchangeThenStash({
    realm: "poe1",
    scenario: served("ended", finishedStashServedLater),
    at: "2026-12-13T12:00:00Z",
  });

  expect(stashRequests(lastRun)).toEqual([]);
}, 60_000);

test("an ended League with no Exchange history stored gets no stash request in a run, while the other Leagues get theirs", async () => {
  const undated = "Affliction";
  const poe1 = servedLeagues("poe1", {
    current: ["Covens"],
    ended: [undated, "Mirage"],
  });
  const withoutHistories = Object.fromEntries(
    Object.entries(poe1.economies[undated]).map(([type, { overview }]) => [
      type,
      { overview, details: {} },
    ]),
  );

  const requests = await syncExchangeThenStash({
    realm: "poe1",
    scenario: {
      poe1: {
        ...poe1,
        economies: { ...poe1.economies, [undated]: withoutHistories },
      },
    },
    at: "2026-12-05T12:00:00Z",
  });

  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const states = await store.stashStates({ realms: ["poe1"] });
    expect(
      states.map(({ league: { name }, standing, lastDay }) => ({
        name,
        standing,
        lastDay,
      })),
    ).toEqual([
      { name: undated, standing: "ended", lastDay: null },
      { name: "Covens", standing: "current", lastDay: "2026-12-05" },
      { name: "Mirage", standing: "ended", lastDay: "2026-12-05" },
    ]);
  } finally {
    await store.close();
  }

  const leaguesAskedForStash = new Set(
    requests
      .map(({ url }) => new URL(url))
      .filter(({ pathname }) => pathname.includes("/stash/"))
      .map(({ searchParams }) => searchParams.get("league")),
  );
  expect([...leaguesAskedForStash]).toEqual(["Covens", "Mirage"]);
}, 60_000);

test.each<{
  realm: Realm;
  pair: string;
  name: string;
  missingType: string;
}>([
  {
    realm: "poe1",
    pair: "chaos",
    name: "Covens",
    missingType: "UniqueArmour",
  },
  {
    realm: "poe2",
    pair: "divine",
    name: "Runes of Aldur",
    missingType: "UniqueArmours",
  },
])(
  "a $realm League with a listed Stash item whose history poe.ninja answers 404 still finishes its first Stash pass, with every other item's history stored",
  async ({ realm, pair, name, missingType }) => {
    const lastDay = "2026-12-05";
    const missingItemId = "2002";
    const listed = leagueStashEconomy(realm, STASH_TYPES[realm], {
      extraItemsByType: {
        [missingType]: [{ id: 90001, name: "Fourth Armour" }],
      },
    });
    const { overview, histories = {} } = listed[missingType];
    expect(overview.lines.map(({ id }) => String(id))).toContain(missingItemId);
    const stash: Record<string, StashTypeEconomy> = {
      ...listed,
      [missingType]: {
        overview,
        histories: Object.fromEntries(
          Object.entries(histories).filter(
            ([itemId]) => itemId !== missingItemId,
          ),
        ),
      },
    };

    await syncExchangeThenStash({
      realm,
      scenario: {
        [realm]: {
          indexState: {
            economyLeagues: [indexStateLeague(realm, name)],
            oldEconomyLeagues: [],
            buildLeagues: [],
          },
          economies: {
            [name]: leagueEconomy(realm, REALM_TYPES[realm], {
              firstDay: "2026-12-03",
              days: 3,
            }),
          },
          stash: { [name]: stash },
        },
      },
      at: `${lastDay}T12:00:00Z`,
    });

    const stored = await storedStashHistory({ realm, name });
    expect(stored.sort(byHistoryKey)).toEqual(
      servedStashHistory(stash, { pair, countedFrom: lastDay }).sort(
        byHistoryKey,
      ),
    );
    const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      const states = await store.stashStates({ realms: [realm] });
      expect(
        states.map(({ league, pass }) => ({
          name: league.name,
          pass: pass.kind,
        })),
      ).toEqual([{ name, pass: "complete" }]);
    } finally {
      await store.close();
    }
  },
);

test.each<{
  realm: Realm;
  pair: string;
  failing: string;
  other: string;
  failingType: string;
  failingItemId: string;
  fourthItemId: number;
}>([
  {
    realm: "poe1",
    pair: "chaos",
    failing: "Covens",
    other: "Keepers",
    failingType: "BaseType",
    failingItemId: "22002",
    fourthItemId: 22004,
  },
  {
    realm: "poe2",
    pair: "divine",
    failing: "HC Runes of Aldur",
    other: "Runes of Aldur",
    failingType: "PrecursorTablets",
    failingItemId: "9002",
    fourthItemId: 9004,
  },
])(
  "a $realm Stash item whose history request is always rejected stays pending, while the run stores every other item of its League and the whole of the next League, then rejects",
  async ({
    realm,
    pair,
    failing,
    other,
    failingType,
    failingItemId,
    fourthItemId,
  }) => {
    const lastDay = "2026-12-05";
    // PoE 2 settles a day's currency only when two items agree on it: the fourth item keeps two on each day without the failing one.
    const failingStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      rate: 10,
      extraItemsByType: {
        [failingType]: [{ id: fourthItemId, name: `Fourth ${failingType}` }],
      },
    });
    const otherStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      rate: 7,
    });
    expect(Object.keys(failingStash[failingType].histories ?? {})).toContain(
      failingItemId,
    );
    const economy = leagueEconomy(realm, REALM_TYPES[realm], {
      firstDay: "2026-12-03",
      days: 3,
    });

    await expect(
      syncExchangeThenStash({
        realm,
        scenario: {
          [realm]: {
            indexState: {
              economyLeagues: [failing, other].map((name) =>
                indexStateLeague(realm, name),
              ),
              oldEconomyLeagues: [],
              buildLeagues: [],
            },
            economies: { [failing]: economy, [other]: economy },
            stash: { [failing]: failingStash, [other]: otherStash },
          },
        },
        at: `${lastDay}T12:00:00Z`,
        interruptions: [
          {
            ...cutStashHistoryRequest({
              league: failing,
              type: failingType,
              itemId: failingItemId,
            }),
            times: Number.POSITIVE_INFINITY,
          },
        ],
      }),
    ).rejects.toThrow(PoeNinjaError);

    const storedFailing = await storedStashHistory({ realm, name: failing });
    expect(storedFailing.sort(byHistoryKey)).toEqual(
      servedStashHistory(failingStash, { pair, countedFrom: lastDay })
        .filter(({ itemId }) => itemId !== failingItemId)
        .sort(byHistoryKey),
    );
    const storedOther = await storedStashHistory({ realm, name: other });
    expect(storedOther.sort(byHistoryKey)).toEqual(
      servedStashHistory(otherStash, { pair, countedFrom: lastDay }).sort(
        byHistoryKey,
      ),
    );

    const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      const states = await store.stashStates({ realms: [realm] });
      expect(
        states.map(({ league, pass }) => ({
          name: league.name,
          pass: pass.kind,
        })),
      ).toEqual([
        { name: failing, pass: "running" },
        { name: other, pass: "complete" },
      ]);
      const pending = await store.pendingStashItems({
        league: states[0].league,
      });
      expect(
        pending.map(({ type, items }) => ({
          type,
          itemIds: items.map(({ itemId }) => itemId),
        })),
      ).toEqual([{ type: failingType, itemIds: [failingItemId] }]);
    } finally {
      await store.close();
    }
  },
  60_000,
);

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

test("a League whose overview request of one stash type is always rejected begins no Stash pass, while the run stores the whole of the next League, then rejects", async () => {
  const failing = { realm: "poe1", name: "Covens" } as const;
  const other = { realm: "poe1", name: "Keepers" } as const;
  const lastDay = "2026-12-05";
  const otherStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, { rate: 7 });
  const economy = leagueEconomy("poe1", REALM_TYPES.poe1, {
    firstDay: "2026-12-03",
    days: 3,
  });

  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: {
        poe1: {
          indexState: {
            economyLeagues: [failing, other].map(({ name }) =>
              indexStateLeague("poe1", name),
            ),
            oldEconomyLeagues: [],
            buildLeagues: [],
          },
          economies: { [failing.name]: economy, [other.name]: economy },
          stash: {
            [failing.name]: leagueStashEconomy("poe1", STASH_TYPES.poe1, {
              rate: 10,
            }),
            [other.name]: otherStash,
          },
        },
      },
      at: `${lastDay}T12:00:00Z`,
      interruptions: [
        {
          matches: (url) =>
            url.pathname.endsWith("/stash/current/item/overview") &&
            url.searchParams.get("league") === failing.name &&
            url.searchParams.get("type") === "UniqueMap",
          status: 403,
          times: Number.POSITIVE_INFINITY,
        },
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const storedOther = await storedStashHistory(other);
  expect(storedOther.sort(byHistoryKey)).toEqual(
    servedStashHistory(otherStash, {
      pair: "chaos",
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const states = await store.stashStates({ realms: ["poe1"] });
    expect(
      states.map(({ league, pass }) => ({
        name: league.name,
        pass: pass.kind,
      })),
    ).toEqual([
      { name: failing.name, pass: "unstarted" },
      { name: other.name, pass: "complete" },
    ]);
  } finally {
    await store.close();
  }
}, 60_000);

test("a PoE 2 run in which every Stash history request fails leaves nothing settled, so the next run stores every item's history with every day and its currency", async () => {
  const league = { realm: "poe2", name: "Runes of Aldur" } as const;
  const lastDay = "2026-12-05";
  const stash = leagueStashEconomy("poe2", STASH_TYPES.poe2, { days: 8 });
  const scenario: PoeNinjaScenario = {
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", league.name)],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        [league.name]: leagueEconomy("poe2", REALM_TYPES.poe2, {
          firstDay: "2026-11-28",
          days: 8,
        }),
      },
      stash: { [league.name]: stash },
    },
  };
  await expect(
    syncExchangeThenStash({
      realm: "poe2",
      scenario,
      at: `${lastDay}T12:00:00Z`,
      interruptions: [
        {
          matches: (url) =>
            url.pathname.endsWith("/stash/current/item/history"),
          status: 403,
          times: Number.POSITIVE_INFINITY,
        },
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const clock = fakeClock(Date.parse(`${lastDay}T18:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({ scenario, clock });
  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory(league);
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, { pair: "divine", countedFrom: lastDay }).sort(
      byHistoryKey,
    ),
  );
});

test.each([{ status: 429 }, { status: 503 }])(
  "a run whose Stash history request poe.ninja turns away with $status and a Retry-After longer than the client waits rejects, and sends poe.ninja no request after it",
  async ({ status }) => {
    const league = "Covens";
    const turnedAway: Interruption = {
      ...cutStashHistoryRequest({
        league,
        type: "UniqueMap",
        itemId: "16002",
      }),
      status,
      headers: { "retry-after": "3600" },
      times: Number.POSITIVE_INFINITY,
    };
    const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
    const { fetch, requests } = fakePoeNinjaFetch({
      scenario: {
        poe1: {
          indexState: {
            economyLeagues: [indexStateLeague("poe1", league)],
            oldEconomyLeagues: [],
            buildLeagues: [],
          },
          economies: {
            [league]: leagueEconomy("poe1", REALM_TYPES.poe1, {
              firstDay: "2026-12-03",
              days: 3,
            }),
          },
          stash: { [league]: leagueStashEconomy("poe1", STASH_TYPES.poe1) },
        },
      },
      clock,
      interruptions: [turnedAway],
    });
    await runExchangeSync({ realm: "poe1", fetch, clock });

    await expect(runStashSync({ realm: "poe1", fetch, clock })).rejects.toThrow(
      PoeNinjaError,
    );

    const received = requests.map(({ url }) => new URL(url));
    const firstTurnedAway = received.findIndex(turnedAway.matches);
    expect(firstTurnedAway).toBeGreaterThan(-1);
    const sentAfterIt = received
      .slice(firstTurnedAway + 1)
      .map(
        ({ pathname, searchParams }) =>
          `${pathname} ${searchParams.get("type")} ${searchParams.get("id")}`,
      );
    expect(sentAfterIt).toEqual([]);
  },
);
