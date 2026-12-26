// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  type StashTypeEconomy,
  stashOverview,
  switchingStashHistory,
} from "@/test/factories/stash";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutStashHistoryRequest,
  fakePoeNinjaFetch,
  cutOff,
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
import { leagueWithSingleArmour } from "@/test/factories/stash-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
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
