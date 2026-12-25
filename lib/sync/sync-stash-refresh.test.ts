// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  type StashHistoryEntry,
  type StashTypeEconomy,
  pricedStashHistory,
  stashOverview,
} from "@/test/factories/stash";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { etagFor, type ServedRequest } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stash-history";
import { syncExchangeThenStash } from "@/test/helpers/sync-runs";
import { listedItems, itemsAskedFor } from "@/test/helpers/stash-requests";
import {
  servedLeagues,
  poe2TypesListingNothing,
} from "@/test/factories/stash-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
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

test("a second Stash pass requests no history for an item poe.ninja no longer lists, and a later pass that lists the item again requests its history again", async () => {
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
  expect(itemsAskedFor(secondPass)).toEqual(listedItems(withoutItem));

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

test("a day whose currency cannot be settled is left out of a Stash item's history, its other days stored, and the item's next pass asks for its whole history again", async () => {
  const leagueName = "HC Runes of Aldur";
  const firstDay = "2026-11-28";
  const oddDay = "2026-12-02";
  const lastDay = "2026-12-05";
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81];
  // Neither currency: a day in Exalted Orbs would read about 80 times its price.
  const oddDayPrice = (divinePrice: number) => 9 * divinePrice;

  // The sync samples 20 of a type's items without etags; of these 22 it leaves out the two named here.
  const oddItemOutsideSample = "111";
  const wholeItemOutsideSample = "122";
  const weapons = Array.from({ length: 22 }, (_, position) => {
    const id = 101 + position;
    return {
      id,
      name: `Steady Weapon ${position + 1}`,
      prices: exaltedPerDivine.map((_, day) => {
        const price = 0.2 * (position + 1) * (1 + ((position + day) % 3) / 50);
        if (day !== 4) return price;
        return String(id) === wholeItemOutsideSample
          ? null
          : oddDayPrice(price);
      }),
    };
  });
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

  const scenario: PoeNinjaScenario = {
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
  };

  const firstPass = await syncExchangeThenStash({
    realm: "poe2",
    scenario,
    at: `${lastDay}T12:00:00Z`,
    etags: true,
  });

  const stored = await storedStashHistory({ realm: "poe2", name: leagueName });
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, { pair: "divine", countedFrom: lastDay })
      .filter(({ type, day }) => type !== "UniqueWeapons" || day !== oddDay)
      .sort(byHistoryKey),
  );

  const secondPass = await syncExchangeThenStash({
    realm: "poe2",
    scenario,
    at: "2026-12-07T12:00:00Z",
    etags: true,
  });

  const historyRequestOf = (requests: typeof firstPass, itemId: string) =>
    requests.filter(({ url }) => {
      const { pathname, searchParams } = new URL(url);
      return (
        pathname.endsWith("/stash/current/item/history") &&
        searchParams.get("id") === itemId
      );
    });
  const [servedWhole] = historyRequestOf(firstPass, wholeItemOutsideSample);
  expect({
    odd: historyRequestOf(secondPass, oddItemOutsideSample).map(
      ({ ifNoneMatch }) => ifNoneMatch,
    ),
    whole: historyRequestOf(secondPass, wholeItemOutsideSample).map(
      ({ ifNoneMatch }) => ifNoneMatch,
    ),
  }).toEqual({ odd: [null], whole: [etagFor(servedWhole.url)] });
});
