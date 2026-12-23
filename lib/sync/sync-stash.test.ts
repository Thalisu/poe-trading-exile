// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { syncRealms } from "@/lib/sync/sync-realms";
import { syncStash } from "@/lib/sync/sync-stash";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  leagueStashEconomy,
  pricedStashHistory,
  stashOverview,
  switchingStashHistory,
  type PoeNinjaScenario,
  type Realm,
  type RealmScenario,
  type StashHistoryEntry,
  type StashTypeEconomy,
} from "@/test/factories/poe-ninja";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock, type FakeClock } from "@/test/mocks/clock";
import {
  cutStashHistoryRequest,
  etagFor,
  fakePoeNinjaFetch,
  type FakePoeNinja,
  type Interruption,
  type ServedRequest,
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

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

type RunArgs = {
  realm: Realm;
  fetch: FakePoeNinja["fetch"];
  clock: FakeClock;
};

async function runExchangeSync({ realm, fetch, clock }: RunArgs) {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({ realms: [realm], fetch, clock, store });
  } finally {
    await store.close();
  }
}

async function runStashSyncOver({
  realms,
  fetch,
  clock,
}: Omit<RunArgs, "realm"> & { realms: readonly Realm[] }) {
  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncStash({ realms, fetch, clock, store });
  } finally {
    await store.close();
  }
}

async function runStashSync({ realm, fetch, clock }: RunArgs) {
  await runStashSyncOver({ realms: [realm], fetch, clock });
}

/** One run over `realm` at `at`: the Exchange sync, then the Stash sync. Gives back every request poe.ninja received. */
async function syncExchangeThenStash({
  realm,
  scenario,
  at,
  etags,
  interruptions,
}: {
  realm: Realm;
  scenario: PoeNinjaScenario;
  at: string;
  etags?: boolean;
  interruptions?: readonly Interruption[];
}): Promise<readonly ServedRequest[]> {
  const clock = fakeClock(Date.parse(at));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario,
    clock,
    etags,
    interruptions,
  });
  await runExchangeSync({ realm, fetch, clock });
  await runStashSync({ realm, fetch, clock });
  return requests;
}

/** `cut` and every stash history request after it, so the run it cuts stores nothing from there on. */
function cutOff(cut: Interruption): Interruption {
  let reached = false;
  return {
    ...cut,
    matches: (url) => {
      reached ||= cut.matches(url);
      return reached && url.pathname.endsWith("/stash/current/item/history");
    },
    times: Number.POSITIVE_INFINITY,
  };
}

const poe2TypesListingNothing = (): Record<string, StashTypeEconomy> =>
  Object.fromEntries(
    STASH_TYPES.poe2.map((type) => [
      type,
      { overview: stashOverview("poe2", []) },
    ]),
  );

/** A PoE 2 stash type whose items' prices all went from Exalted to Divine Orbs after `lastExaltedDay`; see `switchingStashHistory`. */
function switchingType(
  change: Parameters<typeof switchingStashHistory>[1],
  items: readonly {
    id: number;
    name: string;
    divinePrices: readonly (number | null)[];
  }[],
): StashTypeEconomy {
  return {
    overview: stashOverview(
      "poe2",
      items.map(({ id, name }) => ({ id, name })),
    ),
    histories: Object.fromEntries(
      items.map(({ id, divinePrices }) => [
        String(id),
        switchingStashHistory(divinePrices, change),
      ]),
    ),
  };
}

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

/** A PoE 2 League whose every price went from Exalted to Divine Orbs after `lastExaltedDay`: UniqueArmours lists one item, too few to settle its own days, and UniqueWeapons four. `jewelsLastExaltedDay` adds three UniqueJewels items whose prices went to Divine Orbs after that day instead. */
function leagueWithSingleArmour({
  jewelsLastExaltedDay,
}: { jewelsLastExaltedDay?: string } = {}) {
  const league = "HC Runes of Aldur";
  const firstDay = "2026-11-28";
  const lastExaltedDay = "2026-12-01";
  const lastDay = "2026-12-05";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81];
  const change = { firstDay, lastExaltedDay, exaltedPerDivine };

  const stash: Record<string, StashTypeEconomy> = {
    ...poe2TypesListingNothing(),
    UniqueArmours: switchingType(change, [
      {
        id: 101,
        name: "Only Helmet",
        divinePrices: [5, 5.2, 4.9, 5.1, 5.4, 5.2, 5, 4.8],
      },
    ]),
    UniqueWeapons: switchingType(change, [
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
    ]),
    ...(jewelsLastExaltedDay !== undefined && {
      UniqueJewels: switchingType(
        { ...change, lastExaltedDay: jewelsLastExaltedDay },
        [
          {
            id: 201,
            name: "Steady Ruby",
            divinePrices: [1.5, 1.4, 1.6, 1.5, 1.45, 1.6, 1.7, 1.6],
          },
          {
            id: 202,
            name: "Cheap Emerald",
            divinePrices: [0.7, 0.75, 0.72, 0.68, 0.7, 0.74, 0.7, 0.66],
          },
          {
            id: 203,
            name: "Dear Sapphire",
            divinePrices: [20, 21, 19, 20, 22, 23, 21, 20],
          },
        ],
      ),
    }),
  };

  const scenario: PoeNinjaScenario = {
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
  };

  return { league, lastExaltedDay, lastDay, stash, scenario };
}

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

const listedItems = (stash: Record<string, StashTypeEconomy>) =>
  Object.entries(stash)
    .flatMap(([listedType, { overview }]) =>
      overview.lines.map(({ id }) => `${listedType} ${id}`),
    )
    .sort();

const itemsAskedFor = (requests: readonly ServedRequest[]) =>
  requests
    .map(({ url }) => new URL(url))
    .filter(({ pathname }) =>
      pathname.endsWith("/stash/current/item/history"),
    )
    .map(
      ({ searchParams }) =>
        `${searchParams.get("type")} ${searchParams.get("id")}`,
    )
    .sort();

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

const servedLeagues = (
  realm: Realm,
  { current, ended = [] }: { current: string[]; ended?: string[] },
): RealmScenario => {
  const leagues = [...current, ...ended];
  return {
    indexState: {
      economyLeagues: current.map((name) => indexStateLeague(realm, name)),
      oldEconomyLeagues: ended.map((name) => indexStateLeague(realm, name)),
      buildLeagues: [],
    },
    economies: Object.fromEntries(
      leagues.map((name) => [
        name,
        leagueEconomy(realm, REALM_TYPES[realm], {
          firstDay: "2026-11-28",
          days: 8,
        }),
      ]),
    ),
    stash: Object.fromEntries(
      leagues.map((name) => [
        name,
        leagueStashEconomy(realm, STASH_TYPES[realm]),
      ]),
    ),
  };
};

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
