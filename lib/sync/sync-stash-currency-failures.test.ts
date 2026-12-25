// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutStashHistoryRequest,
  fakePoeNinjaFetch,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stash-history";
import {
  runExchangeSync,
  runStashSync,
  syncExchangeThenStash,
} from "@/test/helpers/sync-runs";
import {
  switchingLeague,
  switchingType,
  leagueWithSingleArmour,
} from "@/test/factories/stash-leagues";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { leagueStashEconomy } from "@/test/factories/stash";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a PoE 2 Stash pass in which a failed history request leaves a type too few histories to settle its earlier days ends up storing every day of every item of the type once a later run resumes it", async () => {
  // Two histories are the fewest that can agree on a day, and no other type lists an item to fill the days in.
  const { league, lastExaltedDay, lastDay, stash, scenario } = switchingLeague(
    (change) => ({
      UniqueWeapons: switchingType(change, [
        {
          id: 1,
          name: "Steady Bow",
          divinePrices: [2, 2.2, 2.1, 2.3, 2.2, 2.4, 2.3, 2.1],
        },
        {
          id: 2,
          name: "Steady Mace",
          divinePrices: [0.4, 0.38, 0.42, 0.45, 0.41, 0.39, 0.36, 0.4],
        },
      ]),
    }),
  );
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [
      cutStashHistoryRequest({ league, type: "UniqueWeapons", itemId: "2" }),
    ],
  });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (_type, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass in which the failed history requests are the only ones holding a type's earlier days ends up storing every day of every item of the type once a later run resumes it", async () => {
  const latestDayOnly = (price: number) => [
    ...Array.from({ length: 7 }, () => null),
    price,
  ];
  const { league, lastExaltedDay, lastDay, stash, scenario } = switchingLeague(
    (change) => ({
      UniqueWeapons: switchingType(change, [
        {
          id: 1,
          name: "Steady Bow",
          divinePrices: [2, 2.2, 2.1, 2.3, 2.2, 2.4, 2.3, 2.1],
        },
        {
          id: 2,
          name: "Steady Mace",
          divinePrices: [0.4, 0.38, 0.42, 0.45, 0.41, 0.39, 0.36, 0.4],
        },
        {
          id: 3,
          name: "Staff first listed on the latest day",
          divinePrices: latestDayOnly(12),
        },
        {
          id: 4,
          name: "Spear first listed on the latest day",
          divinePrices: latestDayOnly(1.1),
        },
      ]),
    }),
  );
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: ["1", "2"].map((itemId) =>
      cutStashHistoryRequest({ league, type: "UniqueWeapons", itemId }),
    ),
  });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (_type, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass in which every history request of one type fails ends up storing every day of another type's single item, each against the currency the failed type shows that day was priced in, once a later run resumes it", async () => {
  const { league, lastExaltedDay, lastDay, stash, scenario } =
    leagueWithSingleArmour();
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: stash.UniqueWeapons.overview.lines.map(({ id }) =>
      cutStashHistoryRequest({
        league,
        type: "UniqueWeapons",
        itemId: String(id),
      }),
    ),
  });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (_type, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass cut by failed history requests on one day and resumed on the next day stores that next day too, along with every other day, for the items the cut run left unread", async () => {
  const weapons = [
    {
      id: 1,
      name: "Steady Bow",
      divinePrices: [2, 2.2, 2.1, 2.3, 2.2, 2.4, 2.3, 2.1],
    },
    {
      id: 2,
      name: "Cheap Bow",
      divinePrices: [0.05, 0.055, 0.05, 0.046, 0.05, 0.053, 0.05, 0.047],
    },
    {
      id: 3,
      name: "Steady Mace",
      divinePrices: [0.4, 0.38, 0.42, 0.45, 0.41, 0.39, 0.36, 0.4],
    },
    {
      id: 4,
      name: "Dear Staff",
      divinePrices: [12, 13, 12.5, 11.5, 12, 13.5, 14, 13],
    },
  ];
  const leagueServedOver = (days: number) =>
    switchingLeague(
      (change) => ({
        UniqueWeapons: switchingType(
          change,
          weapons.map(({ divinePrices, ...weapon }) => ({
            ...weapon,
            divinePrices: divinePrices.slice(0, days),
          })),
        ),
      }),
      { days },
    );
  // Two items, so that they can settle the new day between themselves.
  const cutItemIds = ["3", "4"];
  const cutDay = leagueServedOver(7);
  const nextDay = leagueServedOver(8);

  await expect(
    syncExchangeThenStash({
      realm: "poe2",
      scenario: cutDay.scenario,
      at: `${cutDay.lastDay}T12:00:00Z`,
      interruptions: cutItemIds.map((itemId) =>
        cutStashHistoryRequest({
          league: cutDay.league,
          type: "UniqueWeapons",
          itemId,
        }),
      ),
    }),
  ).rejects.toThrow(PoeNinjaError);

  await syncExchangeThenStash({
    realm: "poe2",
    scenario: nextDay.scenario,
    at: `${nextDay.lastDay}T12:00:00Z`,
  });

  const stored = await storedStashHistory({
    realm: "poe2",
    name: nextDay.league,
  });
  expect(
    stored
      .filter(({ itemId }) => cutItemIds.includes(itemId))
      .sort(byHistoryKey),
  ).toEqual(
    servedStashHistory(nextDay.stash, {
      pair: (_type, day) =>
        day <= nextDay.lastExaltedDay ? "exalted" : "divine",
      countedFrom: nextDay.lastDay,
    })
      .filter(({ itemId }) => cutItemIds.includes(itemId))
      .sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass resumed for items nobody listed on the League's latest day never stores their older exalted days as divine, leaving out the days it can settle no currency for", async () => {
  const unreadItemIds = ["1", "2"];
  const { league, lastDay, stash, scenario } = switchingLeague((change) => ({
    UniqueWeapons: switchingType(change, [
      {
        id: 1,
        name: "Bow last listed on the last exalted day",
        divinePrices: [2, 2.2, 2.1, 2.3, null, null, null, null],
      },
      {
        id: 2,
        name: "Mace last listed on the last exalted day",
        divinePrices: [0.4, 0.38, 0.42, 0.45, null, null, null, null],
      },
      {
        id: 3,
        name: "Staff first listed on the latest day",
        divinePrices: [null, null, null, null, null, null, null, 12],
      },
      {
        id: 4,
        name: "Spear first listed on the latest day",
        divinePrices: [null, null, null, null, null, null, null, 1.1],
      },
    ]),
  }));
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: unreadItemIds.map((itemId) =>
      cutStashHistoryRequest({ league, type: "UniqueWeapons", itemId }),
    ),
  });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, { pair: "divine", countedFrom: lastDay })
      .filter(({ itemId }) => !unreadItemIds.includes(itemId))
      .sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass in which the failed history requests are the only ones holding a type's days since its switch to divine ends up storing every day of every item of the type against the currency it was priced in, once a later run resumes it", async () => {
  const { league, lastExaltedDay, lastDay, stash, scenario } = switchingLeague(
    (change) => ({
      UniqueWeapons: switchingType(change, [
        {
          id: 1,
          name: "Bow last listed on the last exalted day",
          divinePrices: [2, 2.2, 2.1, 2.3, null, null, null, null],
        },
        {
          id: 2,
          name: "Mace last listed on the last exalted day",
          divinePrices: [0.4, 0.38, 0.42, 0.45, null, null, null, null],
        },
        {
          id: 3,
          name: "Staff listed every day",
          divinePrices: [12, 13, 12.5, 11.5, 12, 13.5, 14, 13],
        },
        {
          id: 4,
          name: "Spear listed every day",
          divinePrices: [1.1, 1.2, 1.15, 1.1, 1.05, 1.1, 1.2, 1.1],
        },
      ]),
    }),
  );
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: ["3", "4"].map((itemId) =>
      cutStashHistoryRequest({ league, type: "UniqueWeapons", itemId }),
    ),
  });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (_type, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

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
