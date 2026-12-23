// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { averageListings, leagueDay } from "@/lib/economy/types";
import { readStash } from "@/lib/ranking/stash-ranking";
import {
  indexStateLeague,
  leagueEconomy,
  leagueStashEconomy,
  pricedStashHistory,
  stashOverview,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

const realm = "poe1";
const type = "UniqueWeapon";

type ServedStashItem = {
  id: number;
  name: string;
  /** Daily prices in chaos from Day 0, null on a day nobody listed the item. */
  chaosPrices: readonly (number | null)[];
  listings: readonly number[];
};

/** PoE 1 with one current League, Dawn, whose five League days (0 to 4) end on the fake clock's day. */
function dawnScenario({
  divineInChaos,
  items,
}: {
  divineInChaos: readonly number[];
  items: readonly ServedStashItem[];
}): PoeNinjaScenario {
  return {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: leagueEconomy(realm, REALM_TYPES[realm], {
          firstDay: "2026-12-01",
          days: 5,
          dailyRatesByItem: { divine: divineInChaos },
        }),
      },
      stash: {
        Dawn: {
          ...leagueStashEconomy(realm, STASH_TYPES[realm]),
          [type]: {
            overview: stashOverview(
              realm,
              items.map(({ id, name }) => ({ id, name })),
            ),
            histories: Object.fromEntries(
              items.map(({ id, chaosPrices, listings }) => [
                String(id),
                pricedStashHistory(chaosPrices, { counts: listings }),
              ]),
            ),
          },
        },
      },
    },
  };
}

test("ranks a stash type's items into Risers and Fallers by Change from Day 0 to League day N in the Base currency, each row with its average daily listing count over the Window", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 125, 200, 400, 50],
    items: [
      {
        id: 1001,
        name: "Starforge",
        chaosPrices: [400, 500, 1000, 4000, 10],
        listings: [10, 20, 60, 500, 500],
      },
      {
        id: 1002,
        name: "Voidforge",
        chaosPrices: [100, 250, 500, 100, 20],
        listings: [4, 6, 11, 900, 900],
      },
      {
        id: 1003,
        name: "Paradoxica",
        chaosPrices: [100, 150, 150, 1000, 1000],
        listings: [30, 45, 45, 1, 1],
      },
      {
        id: 1004,
        name: "Mjolner",
        chaosPrices: [200, null, 160, 2000, 2000],
        listings: [12, 0, 20, 300, 300],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answer = await readStash({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [] },
          upTo: leagueDay(2),
          fewListings: "shown",
          listingFloor: averageListings(0),
        },
        item: undefined,
      });

      expect(answer.kind).toBe("ranked");
      if (answer.kind !== "ranked") return;
      const rowsOf = (rows: typeof answer.risers) =>
        rows.map(({ item, rank, change, listings }) => ({
          name: item.name,
          rank,
          change,
          listings,
        }));
      expect({
        risers: rowsOf(answer.risers),
        fallers: rowsOf(answer.fallers),
      }).toEqual({
        risers: [
          {
            name: "Voidforge",
            rank: 1,
            change: expect.closeTo(1.5),
            listings: expect.closeTo(7),
          },
          {
            name: "Starforge",
            rank: 2,
            change: expect.closeTo(0.25),
            listings: expect.closeTo(30),
          },
        ],
        fallers: [
          {
            name: "Mjolner",
            rank: 1,
            change: expect.closeTo(-0.6),
            listings: expect.closeTo(16),
          },
          {
            name: "Paradoxica",
            rank: 2,
            change: expect.closeTo(-0.25),
            listings: expect.closeTo(40),
          },
        ],
      });
    },
  );
});
