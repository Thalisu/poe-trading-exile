// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  pricedStashHistory,
  stashOverview,
  switchingStashHistory,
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
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stash-history";
import {
  runExchangeSync,
  runStashSync,
  syncExchangeThenStash,
} from "@/test/helpers/sync-runs";
import {
  poe2TypesListingNothing,
  switchingType,
  leagueWithSingleArmour,
} from "@/test/factories/stash-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("each day of a Stash item is stored against the currency its type was priced in that day, even for an item whose own price jumped on the day of the change", async () => {
  const league = "HC Runes of Aldur";
  const firstDay = "2026-11-26";
  const lastDay = "2026-12-05";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81, 82, 81.5];
  const weaponsLastExaltedDay = "2026-11-30";
  const armoursLastExaltedDay = "2026-12-01";

  const stash: Record<string, StashTypeEconomy> = {
    ...leagueStashEconomy("poe2", STASH_TYPES.poe2, { days: 10 }),
    UniqueWeapons: switchingType(
      { firstDay, lastExaltedDay: weaponsLastExaltedDay, exaltedPerDivine },
      [
        {
          id: 1,
          name: "Steady Bow",
          divinePrices: [2, 2.2, 2.1, 2.3, 2.2, 2.4, 2.3, 2.1, 2.2, 2.3],
        },
        {
          id: 2,
          name: "Cheap Bow",
          divinePrices: [
            0.05, 0.055, 0.05, 0.046, 0.05, 0.053, 0.05, 0.047, 0.045, 0.048,
          ],
        },
        {
          id: 3,
          name: "Steady Mace",
          divinePrices: [
            0.4, 0.38, 0.42, 0.45, 0.41, 0.39, 0.36, 0.4, 0.42, 0.4,
          ],
        },
        {
          id: 4,
          name: "Dear Staff",
          divinePrices: [12, 13, 12.5, 11.5, 12, 13.5, 14, 13, 12.5, 13],
        },
        {
          id: 5,
          name: "Mace that rose 30 times on the switch day",
          divinePrices: [0.1, 0.11, 0.105, 0.1, 0.1, 3, 3.1, 2.9, 3, 3.2],
        },
        {
          id: 6,
          name: "Spear nobody listed on the last exalted day",
          divinePrices: [1, 0.9, 1, 1.1, null, 1.2, 1.1, 1, 0.95, 1.05],
        },
      ],
    ),
    UniqueArmours: switchingType(
      { firstDay, lastExaltedDay: armoursLastExaltedDay, exaltedPerDivine },
      [
        {
          id: 101,
          name: "Steady Helmet",
          divinePrices: [5, 5.2, 4.9, 5.1, 5.4, 5.2, 5, 4.8, 5.1, 5.3],
        },
        {
          id: 102,
          name: "Cheap Gloves",
          divinePrices: [
            0.03, 0.032, 0.035, 0.033, 0.03, 0.031, 0.034, 0.032, 0.03, 0.029,
          ],
        },
        {
          id: 103,
          name: "Steady Boots",
          divinePrices: [
            0.7, 0.75, 0.72, 0.68, 0.7, 0.74, 0.7, 0.66, 0.69, 0.71,
          ],
        },
        {
          id: 104,
          name: "Dear Shield",
          divinePrices: [20, 21, 19, 20, 22, 23, 21, 20, 19, 20],
        },
        {
          id: 105,
          name: "Steady Robe",
          divinePrices: [1.5, 1.4, 1.6, 1.5, 1.45, 1.6, 1.7, 1.6, 1.5, 1.55],
        },
      ],
    ),
  };

  await syncExchangeThenStash({
    realm: "poe2",
    scenario: {
      poe2: {
        indexState: {
          economyLeagues: [indexStateLeague("poe2", league)],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: {
          [league]: leagueEconomy("poe2", REALM_TYPES.poe2, {
            firstDay,
            days: 10,
            dailyRatesByItem: {
              exalted: {
                byPair: { divine: exaltedPerDivine.map((rate) => 1 / rate) },
              },
            },
          }),
        },
        stash: { [league]: stash },
      },
    },
    at: `${lastDay}T12:00:00Z`,
  });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (type, day) =>
        (type === "UniqueWeapons" && day <= weaponsLastExaltedDay) ||
        (type === "UniqueArmours" && day <= armoursLastExaltedDay)
          ? "exalted"
          : "divine",
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

test("each day of a Stash type with a single item is stored against the currency the League's other types show that day was priced in", async () => {
  const { league, lastExaltedDay, lastDay, stash, scenario } =
    leagueWithSingleArmour();

  await syncExchangeThenStash({
    realm: "poe2",
    scenario,
    at: `${lastDay}T12:00:00Z`,
  });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (_type, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

test("a day the League's other types show priced in different currencies is left out of a Stash type's single item, its other days stored against the currency those types agree on", async () => {
  const jewelsLastExaltedDay = "2026-12-03";
  const disputedDays = ["2026-12-02", "2026-12-03"];
  const { league, lastExaltedDay, lastDay, stash, scenario } =
    leagueWithSingleArmour({ jewelsLastExaltedDay });

  await syncExchangeThenStash({
    realm: "poe2",
    scenario,
    at: `${lastDay}T12:00:00Z`,
  });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (type, day) =>
        day <= (type === "UniqueJewels" ? jewelsLastExaltedDay : lastExaltedDay)
          ? "exalted"
          : "divine",
      countedFrom: lastDay,
    })
      .filter(
        ({ type, day }) =>
          type !== "UniqueArmours" || !disputedDays.includes(day),
      )
      .sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass resumed by a later run stores each day of a type's single item against the currency the League's other types show that day was priced in, even when the cut run stored those types in full", async () => {
  const { league, lastExaltedDay, lastDay, stash, scenario } =
    leagueWithSingleArmour();
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [
      cutStashHistoryRequest({ league, type: "UniqueArmours", itemId: "101" }),
    ],
  });
  const served = servedStashHistory(stash, {
    pair: (_type, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
    countedFrom: lastDay,
  }).sort(byHistoryKey);
  await runExchangeSync({ realm: "poe2", fetch, clock });

  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );
  const storedByCutRun = await storedStashHistory({
    realm: "poe2",
    name: league,
  });
  expect(storedByCutRun.sort(byHistoryKey)).toEqual(
    served.filter(({ type }) => type === "UniqueWeapons"),
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(served);
});

test("a day whose currency cannot be settled is left out of a Stash item's history, its other days stored, and the item's next pass asks for its whole history again", async () => {
  const leagueName = "HC Runes of Aldur";
  const firstDay = "2026-11-28";
  const oddDay = "2026-12-02";
  const lastDay = "2026-12-05";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81];
  // Neither currency: a day in Exalted Orbs would read about 80 times its price.
  const oddDayPrice = (divinePrice: number) => 9 * divinePrice;

  const weapons = [
    {
      id: 1,
      name: "Steady Bow",
      prices: [2, 2.2, 2.1, 2.3, oddDayPrice(2.2), 2.4, 2.3, 2.1],
    },
    {
      id: 2,
      name: "Cheap Bow",
      prices: [0.05, 0.055, 0.05, 0.046, oddDayPrice(0.05), 0.053, 0.05, 0.047],
    },
    {
      id: 3,
      name: "Steady Mace",
      prices: [0.4, 0.38, 0.42, 0.45, oddDayPrice(0.41), 0.39, 0.36, 0.4],
    },
    {
      id: 4,
      name: "Dear Staff",
      prices: [12, 13, 12.5, 11.5, oddDayPrice(12), 13.5, 14, 13],
    },
    {
      id: 5,
      name: "Spear nobody listed on the odd day",
      prices: [1, 0.9, 1, 1.1, null, 1.2, 1.1, 1],
    },
  ];
  const stash: Record<string, StashTypeEconomy> = {
    ...poe2TypesListingNothing(),
    UniqueWeapons: {
      overview: stashOverview(
        "poe2",
        weapons.map(({ id, name }) => ({ id, name })),
      ),
      histories: Object.fromEntries(
        weapons.map(({ id, prices }) => [
          String(id),
          pricedStashHistory(prices),
        ]),
      ),
    },
  };

  const requests = await syncExchangeThenStash({
    realm: "poe2",
    scenario: {
      poe2: {
        indexState: {
          economyLeagues: [indexStateLeague("poe2", leagueName)],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: {
          [leagueName]: leagueEconomy("poe2", REALM_TYPES.poe2, {
            firstDay,
            days: 8,
            dailyRatesByItem: {
              exalted: {
                byPair: { divine: exaltedPerDivine.map((rate) => 1 / rate) },
              },
            },
          }),
        },
        stash: { [leagueName]: stash },
      },
    },
    at: `${lastDay}T12:00:00Z`,
    etags: true,
  });

  const stored = await storedStashHistory({ realm: "poe2", name: leagueName });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, { pair: "divine", countedFrom: lastDay })
      .filter(({ type, day }) => type !== "UniqueWeapons" || day !== oddDay)
      .sort(byHistoryKey),
  );

  const servedHistoryEtags = new Map(
    requests
      .map(({ url }) => new URL(url))
      .filter(({ pathname }) =>
        pathname.endsWith("/stash/current/item/history"),
      )
      .map((url) => [url.searchParams.get("id"), etagFor(url.toString())]),
  );
  const nextRun = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const [{ league }] = await nextRun.stashStates({ realms: ["poe2"] });
    await nextRun.beginStashPass({
      league,
      listings: STASH_TYPES.poe2.map((type) => ({
        type,
        answer: { kind: "unchanged" },
      })),
      at: new Date("2026-12-06T12:00:00Z"),
    });
    const pending = await nextRun.pendingStashItems({ league });
    expect(pending.find(({ type }) => type === "UniqueWeapons")?.items).toEqual(
      [
        { itemId: "1", etag: null },
        { itemId: "2", etag: null },
        { itemId: "3", etag: null },
        { itemId: "4", etag: null },
        { itemId: "5", etag: servedHistoryEtags.get("5") },
      ],
    );
  } finally {
    await nextRun.close();
  }
});

test("a PoE 2 Stash pass cut short keeps the currency it settled for each day, so the next run stores the type's last item against the same currencies as the items the cut run stored", async () => {
  const league = "HC Runes of Aldur";
  const firstDay = "2026-11-28";
  const lastExaltedDay = "2026-12-01";
  const lastDay = "2026-12-05";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81];

  // More items than the sync samples to settle the currencies, so the last one is still unread when the cut comes.
  const weapons = Array.from({ length: 24 }, (_, position) => ({
    id: 101 + position,
    name: `Steady Weapon ${position + 1}`,
    divinePrices: exaltedPerDivine.map(
      (_, day) => 0.2 * (position + 1) * (1 + ((position + day) % 3) / 50),
    ),
  }));
  const cutItemId = "124";
  const stash: Record<string, StashTypeEconomy> = {
    ...leagueStashEconomy("poe2", STASH_TYPES.poe2, { days: 8 }),
    UniqueWeapons: {
      overview: stashOverview(
        "poe2",
        weapons.map(({ id, name }) => ({ id, name })),
      ),
      histories: Object.fromEntries(
        weapons.map(({ id, divinePrices }) => [
          String(id),
          switchingStashHistory(divinePrices, {
            firstDay,
            lastExaltedDay,
            exaltedPerDivine,
          }),
        ]),
      ),
    },
  };

  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario: {
      poe2: {
        indexState: {
          economyLeagues: [indexStateLeague("poe2", league)],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: {
          [league]: leagueEconomy("poe2", REALM_TYPES.poe2, {
            firstDay,
            days: 8,
            dailyRatesByItem: {
              exalted: {
                byPair: { divine: exaltedPerDivine.map((rate) => 1 / rate) },
              },
            },
          }),
        },
        stash: { [league]: stash },
      },
    },
    clock,
    interruptions: [
      cutStashHistoryRequest({
        league,
        type: "UniqueWeapons",
        itemId: cutItemId,
      }),
    ],
  });
  await runExchangeSync({ realm: "poe2", fetch, clock });

  await expect(runStashSync({ realm: "poe2", fetch, clock })).rejects.toThrow(
    PoeNinjaError,
  );
  const storedByCutRun = await storedStashHistory({
    realm: "poe2",
    name: league,
  });
  const weaponsStoredByCutRun = new Set(
    storedByCutRun
      .filter(({ type }) => type === "UniqueWeapons")
      .map(({ itemId }) => itemId),
  );
  expect([...weaponsStoredByCutRun].sort()).toEqual(
    weapons.map(({ id }) => String(id)).filter((id) => id !== cutItemId),
  );

  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory({ realm: "poe2", name: league });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, {
      pair: (type, day) =>
        type === "UniqueWeapons" && day <= lastExaltedDay
          ? "exalted"
          : "divine",
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
});

test("a second PoE 2 Stash pass stores the days poe.ninja served since the first pass, each against the currency settled for it", async () => {
  const league = { realm: "poe2", name: "HC Runes of Aldur" } as const;
  const type = "UniqueWeapons";
  const firstDay = "2026-12-01";
  const firstPassDay = "2026-12-05";
  const lastExaltedDay = "2026-12-06";
  const secondPassDay = "2026-12-08";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81];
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
  ];
  const stashOver = (
    days: number,
    poe2PricedIn: "divine" | "exalted",
  ): Record<string, StashTypeEconomy> => ({
    ...leagueStashEconomy("poe2", STASH_TYPES.poe2, { days }),
    [type]: {
      overview: stashOverview(
        "poe2",
        weapons.map(({ id, name }) => ({ id, name })),
        { poe2PricedIn },
      ),
      histories: Object.fromEntries(
        weapons.map(({ id, divinePrices }) => [
          String(id),
          switchingStashHistory(divinePrices.slice(0, days), {
            firstDay,
            lastExaltedDay,
            exaltedPerDivine: exaltedPerDivine.slice(0, days),
          }),
        ]),
      ),
    },
  });
  const servedWith = (
    days: number,
    stash: Record<string, StashTypeEconomy>,
  ): PoeNinjaScenario => ({
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", league.name)],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        [league.name]: leagueEconomy("poe2", REALM_TYPES.poe2, {
          firstDay,
          days,
          dailyRatesByItem: {
            exalted: {
              byPair: {
                divine: exaltedPerDivine.slice(0, days).map((rate) => 1 / rate),
              },
            },
          },
        }),
      },
      stash: { [league.name]: stash },
    },
  });

  await syncExchangeThenStash({
    realm: league.realm,
    scenario: servedWith(5, stashOver(5, "exalted")),
    at: `${firstPassDay}T12:00:00Z`,
  });
  const secondStash = stashOver(8, "divine");
  await syncExchangeThenStash({
    realm: league.realm,
    scenario: servedWith(8, secondStash),
    at: `${secondPassDay}T12:00:00Z`,
  });

  const stored = (await storedStashHistory(league)).filter(
    (row) => row.type === type,
  );
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(
      { [type]: secondStash[type] },
      {
        pair: (_, day) => (day <= lastExaltedDay ? "exalted" : "divine"),
        countedFrom: secondPassDay,
      },
    ).sort(byHistoryKey),
  );
});

test("a PoE 2 Stash pass in which a failed history request leaves a type too few histories to settle its earlier days ends up storing every day of every item of the type once a later run resumes it", async () => {
  const league = "HC Runes of Aldur";
  const firstDay = "2026-11-28";
  const lastExaltedDay = "2026-12-01";
  const lastDay = "2026-12-05";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81];
  // Two histories are the fewest that can agree on a day, and no other type lists an item to fill the days in.
  const stash: Record<string, StashTypeEconomy> = {
    ...poe2TypesListingNothing(),
    UniqueWeapons: switchingType(
      { firstDay, lastExaltedDay, exaltedPerDivine },
      [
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
      ],
    ),
  };
  const clock = fakeClock(Date.parse(`${lastDay}T12:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({
    scenario: {
      poe2: {
        indexState: {
          economyLeagues: [indexStateLeague("poe2", league)],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: {
          [league]: leagueEconomy("poe2", REALM_TYPES.poe2, {
            firstDay,
            days: 8,
            dailyRatesByItem: {
              exalted: {
                byPair: { divine: exaltedPerDivine.map((rate) => 1 / rate) },
              },
            },
          }),
        },
        stash: { [league]: stash },
      },
    },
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
