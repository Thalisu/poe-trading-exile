// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import {
  averageListings,
  leagueDay,
  type StashItemId,
} from "@/lib/economy/types";
import { readStash } from "@/lib/ranking/stash-ranking";
import {
  indexStateLeague,
  leagueEconomy,
  leagueStashEconomy,
  pricedStashHistory,
  switchingStashHistory,
  type PoeNinjaScenario,
  type StashHistoryEntry,
} from "@/test/factories/poe-ninja";
import {
  dawnScenario,
  stashLeaguesScenario,
  stashLeagueScenario,
} from "@/test/factories/stash-leagues";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { rankedStash } from "@/test/helpers/ranked-stash";
import { storedStashHistory } from "@/test/helpers/stored-rows";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

const realm = "poe1";
const type = "UniqueWeapon";

/** The expected overview point of a League day that has data. */
const ratePoint = (day: number, rate: number, index: number) => ({
  kind: "rate",
  day,
  rate: expect.closeTo(rate),
  index: expect.closeTo(index),
});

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

test("gives the Change of a PoE 2 Stash item whose days are priced in different currencies in the Base currency, each day converted at that day's rates and a day without a rate it needs left out", async () => {
  const league = "Runes of Aldur";
  const firstDay = "2026-11-30";
  const exaltedPerDivine = [200, 250, 400, 320, 500, 400];
  const chaosPerDivineUpToDay4 = [20, 25, 40, 50, 30];
  // The sync settles a day's currency only when at least two items of the type agree on it.
  const weapons = [
    {
      id: 1,
      name: "Bow priced across the switch",
      divinePrices: [0.5, 0.6, 0.4, 0.8, 1, 1.5],
    },
    { id: 2, name: "Steady Mace", divinePrices: [2, 2.1, 2, 2.2, 2.1, 2] },
    { id: 3, name: "Steady Staff", divinePrices: [7, 7.2, 7.1, 7, 6.9, 7] },
  ];
  const scenario = stashLeagueScenario({
    realm: "poe2",
    league,
    type: "UniqueWeapons",
    exchange: {
      firstDay,
      days: 6,
      dailyRatesByItem: {
        exalted: {
          byPair: { divine: exaltedPerDivine.map((rate) => 1 / rate) },
        },
        chaos: {
          byPair: { divine: chaosPerDivineUpToDay4.map((rate) => 1 / rate) },
        },
      },
    },
    items: weapons.map(({ id, name, divinePrices }) => ({
      id,
      name,
      history: switchingStashHistory(divinePrices, {
        firstDay,
        lastExaltedDay: "2026-12-02",
        exaltedPerDivine,
      }),
    })),
  });

  await withSyncedLeagues(
    { realm: "poe2", scenario, leagues: [league] },
    async ({ reader, leagues: [aldur] }) => {
      const answer = await readStash({
        reader,
        query: {
          realm: "poe2",
          base: "chaos",
          type: "UniqueWeapons",
          leagues: { kind: "some", rankBy: aldur, others: [] },
          upTo: leagueDay(5),
          fewListings: "shown",
          listingFloor: averageListings(0),
        },
        item: undefined,
      });

      expect(answer.kind).toBe("ranked");
      if (answer.kind !== "ranked") return;
      const bow = [...answer.risers, ...answer.fallers].find(
        ({ item }) => item.name === "Bow priced across the switch",
      );
      expect({ change: bow?.change, series: bow?.series }).toEqual({
        change: expect.closeTo(2),
        series: [
          { kind: "rate", day: 0, rate: expect.closeTo(10) },
          { kind: "rate", day: 1, rate: expect.closeTo(15) },
          { kind: "rate", day: 2, rate: expect.closeTo(16) },
          { kind: "rate", day: 3, rate: expect.closeTo(40) },
          { kind: "rate", day: 4, rate: expect.closeTo(30) },
        ],
      });
    },
  );
});

test("leaves Stash items under the Listing floor out of both tables by default, and with few listings shown places them at their rank, each marked as under the floor", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: [
      {
        id: 1001,
        name: "Thin top riser",
        chaosPrices: [100, 200, 500, 500, 500],
        listings: [1, 2, 3, 500, 500],
      },
      {
        id: 1002,
        name: "Riser at the floor",
        chaosPrices: [100, 200, 300, 300, 300],
        listings: [5, 15, 10, 1, 1],
      },
      {
        id: 1003,
        name: "Riser over the floor on its last day only",
        chaosPrices: [100, 150, 200, 200, 200],
        listings: [1, 1, 22, 500, 500],
      },
      {
        id: 1004,
        name: "Busy riser",
        chaosPrices: [100, 120, 150, 150, 150],
        listings: [30, 40, 50, 1, 1],
      },
      {
        id: 1005,
        name: "Thin top faller",
        chaosPrices: [100, 50, 10, 10, 10],
        listings: [2, 1, 1, 500, 500],
      },
      {
        id: 1006,
        name: "Busy faller",
        chaosPrices: [100, 80, 50, 50, 50],
        listings: [30, 40, 50, 1, 1],
      },
      {
        id: 1007,
        name: "Faller over the floor on Day 0 only",
        chaosPrices: [100, 90, 70, 70, 70],
        listings: [22, 1, 1, 500, 500],
      },
      {
        id: 1008,
        name: "Busy slow faller",
        chaosPrices: [100, 95, 90, 90, 90],
        listings: [30, 40, 50, 1, 1],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const tablesWith = async (fewListings: "hidden" | "shown") => {
        const answer = await readStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
            upTo: leagueDay(2),
            fewListings,
            listingFloor: averageListings(10),
          },
          item: undefined,
        });
        if (answer.kind !== "ranked") return answer;
        const rowsOf = (rows: typeof answer.risers) =>
          rows.map(({ item, rank, mark }) => ({ name: item.name, rank, mark }));
        return {
          risers: rowsOf(answer.risers),
          fallers: rowsOf(answer.fallers),
        };
      };
      const low = { kind: "low" };
      const normal = { kind: "normal" };

      expect({
        hidden: await tablesWith("hidden"),
        shown: await tablesWith("shown"),
      }).toEqual({
        hidden: {
          risers: [
            { name: "Riser at the floor", rank: 1, mark: normal },
            { name: "Busy riser", rank: 2, mark: normal },
          ],
          fallers: [
            { name: "Busy faller", rank: 1, mark: normal },
            { name: "Busy slow faller", rank: 2, mark: normal },
          ],
        },
        shown: {
          risers: [
            { name: "Thin top riser", rank: 1, mark: low },
            { name: "Riser at the floor", rank: 2, mark: normal },
            {
              name: "Riser over the floor on its last day only",
              rank: 3,
              mark: low,
            },
            { name: "Busy riser", rank: 4, mark: normal },
          ],
          fallers: [
            { name: "Thin top faller", rank: 1, mark: low },
            { name: "Busy faller", rank: 2, mark: normal },
            { name: "Faller over the floor on Day 0 only", rank: 3, mark: low },
            { name: "Busy slow faller", rank: 4, mark: normal },
          ],
        },
      });
    },
  );
});

test("ranks each variant of one name as its own row, with its variant beside the name and its own Change and listing count", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: [
      {
        id: 1001,
        name: "Kaom's Heart",
        chaosPrices: [100, 120, 150, 150, 150],
        listings: [10, 20, 30, 500, 500],
      },
      {
        id: 1002,
        name: "Kaom's Heart",
        links: 6,
        chaosPrices: [1000, 2000, 4000, 4000, 4000],
        listings: [1, 2, 6, 500, 500],
      },
      {
        id: 1003,
        name: "Starforge",
        chaosPrices: [400, 300, 100, 100, 100],
        listings: [40, 50, 60, 500, 500],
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
        rows.map(({ item, change, listings }) => ({
          name: item.name,
          variant: item.variant,
          change,
          listings,
        }));
      expect({
        risers: rowsOf(answer.risers),
        fallers: rowsOf(answer.fallers),
      }).toEqual({
        risers: [
          {
            name: "Kaom's Heart",
            variant: "6 links",
            change: expect.closeTo(3),
            listings: expect.closeTo(3),
          },
          {
            name: "Kaom's Heart",
            variant: null,
            change: expect.closeTo(0.5),
            listings: expect.closeTo(20),
          },
        ],
        fallers: [
          {
            name: "Starforge",
            variant: null,
            change: expect.closeTo(-0.75),
            listings: expect.closeTo(50),
          },
        ],
      });
    },
  );
});

test("starts the Change and series of a Stash item first listed after Day 0 at its first data point, answering the League days before it as no data, and carries its first League day", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 125, 200, 400, 50],
    items: [
      {
        id: 1001,
        name: "Starforge",
        chaosPrices: [null, null, 400, null, 250],
        listings: [0, 0, 20, 0, 30],
      },
      {
        id: 1002,
        name: "Voidforge",
        chaosPrices: [100, 250, 400, 800, 150],
        listings: [10, 20, 30, 40, 50],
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
          upTo: leagueDay(4),
          fewListings: "shown",
          listingFloor: averageListings(0),
        },
        item: undefined,
      });

      expect(answer.kind).toBe("ranked");
      if (answer.kind !== "ranked") return;
      const rowOf = (name: string) => {
        const row = [...answer.risers, ...answer.fallers].find(
          ({ item }) => item.name === name,
        );
        return (
          row && { start: row.start, change: row.change, series: row.series }
        );
      };
      expect({
        late: rowOf("Starforge"),
        fromDayZero: rowOf("Voidforge")?.start,
      }).toEqual({
        late: {
          start: { kind: "late", first: 2 },
          change: expect.closeTo(1.5),
          series: [
            { kind: "no-data", day: 0 },
            { kind: "no-data", day: 1 },
            { kind: "rate", day: 2, rate: expect.closeTo(2) },
            { kind: "no-data", day: 3 },
            { kind: "rate", day: 4, rate: expect.closeTo(5) },
          ],
        },
        fromDayZero: { kind: "day-zero" },
      });
    },
  );
});

test("answers that none are synced, naming the type and the Rank by League, when that League holds no synced item of the stash type, and answers empty tables when every synced item is under the Listing floor", async () => {
  const thinType = "UniqueWeapon";
  const emptyType = "UniqueArmour";
  const exchange = leagueEconomy(realm, REALM_TYPES[realm], {
    firstDay: "2026-12-01",
    days: 5,
  });
  const stash = leagueStashEconomy(realm, STASH_TYPES[realm]);
  const withEveryHistory = (
    { overview }: (typeof stash)[string],
    history: readonly StashHistoryEntry[],
  ) => ({
    overview,
    histories: Object.fromEntries(
      overview.lines.map(({ id }) => [String(id), history]),
    ),
  });
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Dawn"),
          indexStateLeague(realm, "Dusk"),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Dawn: exchange, Dusk: exchange },
      stash: {
        Dawn: {
          ...stash,
          [thinType]: withEveryHistory(
            stash[thinType],
            pricedStashHistory([100, 120, 150, 180, 200], {
              counts: [1, 2, 3, 2, 1],
            }),
          ),
          [emptyType]: withEveryHistory(stash[emptyType], []),
        },
        Dusk: stash,
      },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk"] },
    async ({ reader, leagues: [dawn, dusk] }) => {
      const answerFor = (type: typeof thinType | typeof emptyType) =>
        readStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [dusk] },
            upTo: leagueDay(4),
            fewListings: "hidden",
            listingFloor: averageListings(10),
          },
          item: undefined,
        });

      expect(await answerFor(emptyType)).toEqual({
        kind: "none-synced",
        league: "Dawn",
        type: "UniqueArmour",
      });
      expect(await answerFor(thinType)).toMatchObject({
        kind: "ranked",
        risers: [],
        fallers: [],
      });
    },
  );
});

test("answers that the Base currency is not synced, naming it and the Rank by League, when that League holds synced items of the stash type but no history of a Base currency that is not its Pivot", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: [
      {
        id: 1001,
        name: "Starforge",
        chaosPrices: [100, 150, 200, 200, 200],
        listings: [20, 20, 20, 20, 20],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answerIn = (base: "divine" | "exalted") =>
        readStash({
          reader,
          query: {
            realm,
            base,
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
            upTo: leagueDay(2),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item: undefined,
        });

      expect(await answerIn("divine")).toMatchObject({
        kind: "ranked",
        risers: [{ item: { name: "Starforge" } }],
      });
      expect(await answerIn("exalted")).toEqual({
        kind: "base-unsynced",
        league: "Dawn",
        base: "exalted",
      });
    },
  );
});

test("answers that none are synced, naming the type and the Rank by League, when that League has not started, although it holds synced items of the type", async () => {
  const exchange = { firstDay: "2026-12-03", days: 3 };
  const unstartedEconomy = leagueEconomy(realm, REALM_TYPES[realm], exchange);
  for (const pair of unstartedEconomy.Currency.details["divine-orb"].pairs)
    pair.history = [];
  const stash = leagueStashEconomy(realm, STASH_TYPES[realm]);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Dawn"),
          indexStateLeague(realm, "Dusk"),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: unstartedEconomy,
        Dusk: leagueEconomy(realm, REALM_TYPES[realm], exchange),
      },
      stash: { Dawn: stash, Dusk: stash },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk"] },
    async ({ store, reader, leagues: [dawn, dusk] }) => {
      const states = await store.leagueStates({ realm });
      expect(
        Object.fromEntries(
          states.map(({ league, start }) => [league.name, start.kind]),
        ),
      ).toEqual({ Dawn: "awaiting-day-zero", Dusk: "known" });
      const dawnHistory = await storedStashHistory({ realm, name: dawn });
      expect(dawnHistory.filter((row) => row.type === type)).not.toEqual([]);

      const answerRankedBy = (rankBy: typeof dawn) =>
        readStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy, others: [] },
            upTo: leagueDay(2),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item: undefined,
        });

      expect(await answerRankedBy(dusk)).toMatchObject({ kind: "ranked" });
      expect(await answerRankedBy(dawn)).toEqual({
        kind: "none-synced",
        league: "Dawn",
        type: "UniqueWeapon",
      });
    },
  );
});

test("compares a Stash item that is a row of the ranking across every selected League over the Window, with its series, Change and rank in each League", async () => {
  const plainHeart = { id: 1001, name: "Kaom's Heart" };
  const linkedHeart = {
    id: 1002,
    name: "Kaom's Heart",
    links: 6,
    image: "/gen/image/kaoms-heart.png",
  };
  const starforge = { id: 1003, name: "Starforge" };
  const scenario = stashLeaguesScenario({
    realm,
    type,
    leagues: [
      {
        league: "Dawn",
        exchange: {
          firstDay: "2026-12-01",
          days: 5,
          dailyRatesByItem: { divine: [100, 125, 200, 400, 50] },
        },
        items: [
          {
            ...plainHeart,
            history: pricedStashHistory([100, 150, 220, 40, 5]),
          },
          {
            ...linkedHeart,
            history: pricedStashHistory([400, 750, 2000, 40000, 10]),
          },
          {
            ...starforge,
            history: pricedStashHistory([100, 250, 800, 400, 50]),
          },
        ],
      },
      {
        league: "Dusk",
        exchange: {
          firstDay: "2026-11-29",
          days: 7,
          dailyRatesByItem: { divine: [50, 80, 100, 200, 200, 100, 100] },
        },
        items: [
          {
            ...plainHeart,
            history: pricedStashHistory([50, 72, 80, 160, 160, 80, 80]),
          },
          {
            ...linkedHeart,
            history: pricedStashHistory([
              400, 400, 200, 8000, 8000, 9000, 9000,
            ]),
          },
          {
            ...starforge,
            history: pricedStashHistory([50, 160, 300, 600, 600, 300, 300]),
          },
        ],
      },
      {
        league: "Ember",
        exchange: {
          firstDay: "2026-12-02",
          days: 4,
          dailyRatesByItem: { divine: [100, 100, 100, 100] },
        },
        items: [
          { ...plainHeart, history: pricedStashHistory([100, 150, 200, 300]) },
          { ...starforge, history: pricedStashHistory([100, 90, 80, 70]) },
        ],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk", "Ember"] },
    async ({ reader, leagues: [dawn, dusk, ember] }) => {
      const rankedWith = async (item: StashItemId | undefined) => {
        return rankedStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [dusk, ember] },
            upTo: leagueDay(2),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item,
        });
      };
      const picked = (await rankedWith(undefined)).risers.find(
        ({ item }) => item.variant === "6 links",
      );
      if (picked === undefined)
        throw new Error("expected the 6 links Kaom's Heart to be a riser");

      const { overview } = await rankedWith(picked.item.itemId);

      expect(overview).toEqual({
        kind: "compared",
        item: {
          itemId: "1002",
          name: "Kaom's Heart",
          variant: "6 links",
          image: "/gen/image/kaoms-heart.png",
        },
        leagues: [
          {
            kind: "traded",
            league: "Dawn",
            dayZero: "2026-12-01",
            start: { kind: "day-zero" },
            reach: { kind: "full" },
            series: [
              ratePoint(0, 4, 100),
              ratePoint(1, 6, 150),
              ratePoint(2, 10, 250),
            ],
            facts: expect.objectContaining({
              first: { day: 0, rate: expect.closeTo(4) },
              last: { day: 2, rate: expect.closeTo(10) },
              change: expect.closeTo(1.5),
              standing: expect.objectContaining({
                kind: "ranked",
                table: "risers",
                rank: 2,
              }),
            }),
          },
          {
            kind: "traded",
            league: "Dusk",
            dayZero: "2026-11-29",
            start: { kind: "day-zero" },
            reach: { kind: "full" },
            series: [
              ratePoint(0, 8, 100),
              ratePoint(1, 5, 62.5),
              ratePoint(2, 2, 25),
            ],
            facts: expect.objectContaining({
              first: { day: 0, rate: expect.closeTo(8) },
              last: { day: 2, rate: expect.closeTo(2) },
              change: expect.closeTo(-0.75),
              standing: expect.objectContaining({
                kind: "ranked",
                table: "fallers",
                rank: 1,
              }),
            }),
          },
          {
            kind: "not-traded",
            league: "Ember",
            dayZero: "2026-12-02",
            reach: { kind: "full" },
          },
        ],
        verdict: {
          kind: "agreement",
          direction: "rose",
          agreeing: 1,
          of: 3,
        },
      });
    },
  );
});

test("answers a League's days before the Stash item's first data point there as no data in the overview, never as a rate or a zero change", async () => {
  const starforge = { id: 1001, name: "Starforge" };
  const scenario = stashLeaguesScenario({
    realm,
    type,
    leagues: [
      {
        league: "Dawn",
        exchange: {
          firstDay: "2026-12-01",
          days: 5,
          dailyRatesByItem: { divine: [100, 125, 200, 400, 50] },
        },
        items: [
          {
            ...starforge,
            history: pricedStashHistory([200, 500, 600, 1600, 250]),
          },
        ],
      },
      {
        league: "Dusk",
        exchange: {
          firstDay: "2026-11-29",
          days: 7,
          dailyRatesByItem: { divine: [50, 80, 100, 200, 200, 100, 100] },
        },
        items: [
          {
            ...starforge,
            history: pricedStashHistory([null, null, 400, 1200, 400, 900, 900]),
          },
        ],
      },
      {
        league: "Ember",
        exchange: {
          firstDay: "2026-11-30",
          days: 6,
          dailyRatesByItem: { divine: [100, 50, 80, 200, 100, 100] },
        },
        items: [
          {
            ...starforge,
            history: pricedStashHistory([null, null, null, 1000, 800, 900]),
          },
        ],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk", "Ember"] },
    async ({ reader, leagues: [dawn, dusk, ember] }) => {
      const rankedWith = (item: StashItemId | undefined) =>
        rankedStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [dusk, ember] },
            upTo: leagueDay(4),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item,
        });
      const [row] = (await rankedWith(undefined)).risers;

      const { overview } = await rankedWith(row.item.itemId);

      if (overview.kind !== "compared")
        throw new Error("expected the row of Starforge to open");
      expect(
        overview.leagues.map((compared) =>
          compared.kind === "traded"
            ? {
                league: compared.league,
                start: compared.start,
                series: compared.series,
                first: compared.facts.first,
                change: compared.facts.change,
              }
            : compared,
        ),
      ).toEqual([
        {
          league: "Dawn",
          start: { kind: "day-zero" },
          series: [
            ratePoint(0, 2, 100),
            ratePoint(1, 4, 200),
            ratePoint(2, 3, 150),
            ratePoint(3, 4, 200),
            ratePoint(4, 5, 250),
          ],
          first: { day: 0, rate: expect.closeTo(2) },
          change: expect.closeTo(1.5),
        },
        {
          league: "Dusk",
          start: { kind: "late", first: 2 },
          series: [
            { kind: "no-data", day: 0 },
            { kind: "no-data", day: 1 },
            ratePoint(2, 4, 100),
            ratePoint(3, 6, 150),
            ratePoint(4, 2, 50),
          ],
          first: { day: 2, rate: expect.closeTo(4) },
          change: expect.closeTo(-0.5),
        },
        {
          league: "Ember",
          start: { kind: "late", first: 3 },
          series: [
            { kind: "no-data", day: 0 },
            { kind: "no-data", day: 1 },
            { kind: "no-data", day: 2 },
            ratePoint(3, 5, 100),
            ratePoint(4, 8, 160),
          ],
          first: { day: 3, rate: expect.closeTo(5) },
          change: expect.closeTo(0.6),
        },
      ]);
    },
  );
});

test("gives the average listing count in the overview's facts for a League where the item is at or over the Listing floor, and none for a League where it is under it, few listings shown or not", async () => {
  const starforge = { id: 1001, name: "Starforge" };
  const voidforge = { id: 1002, name: "Voidforge" };
  const exchange = {
    firstDay: "2026-12-01",
    days: 5,
    dailyRatesByItem: { divine: [100, 100, 100, 100, 100] },
  };
  const scenario = stashLeaguesScenario({
    realm,
    type,
    leagues: [
      {
        league: "Dawn",
        exchange,
        items: [
          {
            ...starforge,
            history: pricedStashHistory([100, 200, 300, 900, 900], {
              counts: [10, 20, 60, 500, 500],
            }),
          },
          {
            ...voidforge,
            history: pricedStashHistory([100, 200, 400, 900, 900], {
              counts: [2, 9, 4, 700, 700],
            }),
          },
        ],
      },
      {
        league: "Dusk",
        exchange,
        items: [
          {
            ...starforge,
            history: pricedStashHistory([100, 80, 50, 900, 900], {
              counts: [5, 15, 10, 1, 1],
            }),
          },
          {
            ...voidforge,
            history: pricedStashHistory([100, 110, 150, 900, 900], {
              counts: [12, 40, 20, 1, 1],
            }),
          },
        ],
      },
      {
        league: "Ember",
        exchange,
        items: [
          {
            ...starforge,
            history: pricedStashHistory([100, 150, 200, 900, 900], {
              counts: [1, 1, 22, 500, 500],
            }),
          },
          {
            ...voidforge,
            history: pricedStashHistory([100, 50, 20, 900, 900], {
              counts: [1, 2, 3, 500, 500],
            }),
          },
        ],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk", "Ember"] },
    async ({ reader, leagues: [dawn, dusk, ember] }) => {
      const rankedWith = async (
        fewListings: "hidden" | "shown",
        item: StashItemId | undefined,
      ) => {
        return rankedStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [dusk, ember] },
            upTo: leagueDay(2),
            fewListings,
            listingFloor: averageListings(10),
          },
          item,
        });
      };
      const { risers } = await rankedWith("shown", undefined);
      const factsOf = async (name: string, fewListings: "hidden" | "shown") => {
        const row = risers.find(({ item }) => item.name === name);
        if (row === undefined) throw new Error(`expected ${name} to be ranked`);
        const { overview } = await rankedWith(fewListings, row.item.itemId);
        if (overview.kind !== "compared")
          throw new Error(`expected the row of ${name} to open`);
        return overview.leagues.map((compared) => ({
          league: compared.league,
          facts: compared.kind === "traded" ? compared.facts : compared.kind,
        }));
      };
      const facts = (lastRate: number, standing: object) => ({
        first: { day: 0, rate: expect.closeTo(1) },
        last: { day: 2, rate: expect.closeTo(lastRate) },
        change: expect.closeTo(lastRate - 1),
        standing,
      });
      const ranked = (
        table: "risers" | "fallers",
        rank: number,
        mark: object,
      ) => ({ kind: "ranked", table, rank, mark });
      const normal = (listings: number) => ({
        kind: "normal",
        listings: expect.closeTo(listings),
      });
      const low = { kind: "low" };

      expect({
        shown: await factsOf("Starforge", "shown"),
        hidden: await factsOf("Starforge", "hidden"),
        shownUnderFloorInRankBy: await factsOf("Voidforge", "shown"),
      }).toEqual({
        shown: [
          { league: "Dawn", facts: facts(3, ranked("risers", 2, normal(30))) },
          {
            league: "Dusk",
            facts: facts(0.5, ranked("fallers", 1, normal(10))),
          },
          { league: "Ember", facts: facts(2, ranked("risers", 1, low)) },
        ],
        hidden: [
          { league: "Dawn", facts: facts(3, ranked("risers", 1, normal(30))) },
          {
            league: "Dusk",
            facts: facts(0.5, ranked("fallers", 1, normal(10))),
          },
          { league: "Ember", facts: facts(2, { kind: "under-floor" }) },
        ],
        shownUnderFloorInRankBy: [
          { league: "Dawn", facts: facts(4, ranked("risers", 1, low)) },
          {
            league: "Dusk",
            facts: facts(1.5, ranked("risers", 1, normal(24))),
          },
          { league: "Ember", facts: facts(0.2, ranked("fallers", 1, low)) },
        ],
      });
    },
  );
});

test("opens no overview for an item that is not a row of the ranking, one hidden under the Listing floor included", async () => {
  const starforge = { id: 1001, name: "Starforge" };
  const voidforge = { id: 1002, name: "Voidforge" };
  const kaomsHeart = { id: 1003, name: "Kaom's Heart" };
  const dreamfeather = { id: 1004, name: "Dreamfeather" };
  const soulTaker = { id: 1005, name: "Soul Taker" };
  const exchange = {
    firstDay: "2026-12-01",
    days: 5,
    dailyRatesByItem: { divine: [100, 100, 100, 100, 100] },
  };
  const rising = [100, 200, 300, 300, 300];
  const falling = [100, 80, 50, 50, 50];
  const overFloor = { counts: [30, 30, 30, 30, 30] };
  const underFloor = { counts: [2, 2, 2, 2, 2] };
  const scenario = stashLeaguesScenario({
    realm,
    type,
    leagues: [
      {
        league: "Dawn",
        exchange,
        items: [
          { ...starforge, history: pricedStashHistory(rising, overFloor) },
          {
            ...voidforge,
            history: pricedStashHistory([100, 300, 500, 500, 500], underFloor),
          },
          { ...kaomsHeart, history: pricedStashHistory(falling, overFloor) },
        ],
      },
      {
        league: "Dusk",
        exchange,
        items: [
          { ...starforge, history: pricedStashHistory(rising, overFloor) },
          { ...voidforge, history: pricedStashHistory(rising, overFloor) },
          { ...dreamfeather, history: pricedStashHistory(rising, overFloor) },
        ],
      },
      {
        league: "Ember",
        exchange,
        items: [
          { ...soulTaker, history: pricedStashHistory(rising, overFloor) },
        ],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk", "Ember"] },
    async ({ reader, leagues: [dawn, dusk, unselected] }) => {
      const query = {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [dusk] },
        upTo: leagueDay(2),
        fewListings: "hidden",
        listingFloor: averageListings(10),
      } as const;
      const idIn = async (rankBy: typeof dawn, name: string) => {
        const { risers, fallers } = await rankedStash({
          reader,
          query: {
            ...query,
            leagues: { kind: "some", rankBy, others: [] },
          },
          item: undefined,
        });
        const row = [...risers, ...fallers].find(
          ({ item }) => item.name === name,
        );
        if (row === undefined) throw new Error(`expected ${name} to be ranked`);
        return row.item.itemId;
      };
      const answerFor = async (
        item: StashItemId,
        fewListings: "hidden" | "shown" = "hidden",
      ) => {
        const { risers, fallers, overview } = await rankedStash({
          reader,
          query: { ...query, fewListings },
          item,
        });
        return {
          risers: risers.map(({ item }) => item.name),
          fallers: fallers.map(({ item }) => item.name),
          overview,
        };
      };
      const voidforgeId = await idIn(dusk, "Voidforge");
      const opened = (name: string) =>
        expect.objectContaining({
          kind: "compared",
          item: expect.objectContaining({ name }),
        });
      const closed = {
        risers: ["Starforge"],
        fallers: ["Kaom's Heart"],
        overview: { kind: "closed" },
      };

      expect({
        visibleRiser: await answerFor(await idIn(dawn, "Starforge")),
        visibleFaller: await answerFor(await idIn(dawn, "Kaom's Heart")),
        hiddenUnderFloor: await answerFor(voidforgeId),
        sameItemShown: await answerFor(voidforgeId, "shown"),
        onlyInAnotherLeague: await answerFor(await idIn(dusk, "Dreamfeather")),
        inNoSelectedLeague: await answerFor(
          await idIn(unselected, "Soul Taker"),
        ),
      }).toEqual({
        visibleRiser: { ...closed, overview: opened("Starforge") },
        visibleFaller: { ...closed, overview: opened("Kaom's Heart") },
        hiddenUnderFloor: closed,
        sameItemShown: {
          risers: ["Voidforge", "Starforge"],
          fallers: ["Kaom's Heart"],
          overview: opened("Voidforge"),
        },
        onlyInAnotherLeague: closed,
        inNoSelectedLeague: closed,
      });
    },
  );
});

/** 205 Risers and 205 Fallers: on Day 2 the strongest ranks first and "Riser 3" 203rd, on Day 1 the order is reversed. */
const scenarioOf205RowsPerTable = () =>
  dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: Array.from({ length: 205 }, (_, index) => index + 1).flatMap(
      (strength) => [
        {
          id: 1000 + strength,
          name: `Riser ${strength}`,
          chaosPrices: [1000, 1206 - strength, 1000 + strength, 1000, 1000],
          listings: [20, 20, 20, 20, 20],
        },
        {
          id: 2000 + strength,
          name: `Faller ${strength}`,
          chaosPrices: [1000, 794 + strength, 1000 - strength, 1000, 1000],
          listings: [20, 20, 20, 20, 20],
        },
      ],
    ),
  });

const top200 = (name: "Riser" | "Faller") =>
  Array.from({ length: 200 }, (_, index) => ({
    name: `${name} ${205 - index}`,
    rank: index + 1,
  }));

const namedRanks = (rows: Awaited<ReturnType<typeof rankedStash>>["risers"]) =>
  rows.map(({ item, rank }) => ({ name: item.name, rank }));

test("answers at most the top 200 rows in Risers and in Fallers, in rank order, however many items of the stash type rank in each", async () => {
  const scenario = scenarioOf205RowsPerTable();

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const { risers, fallers } = await rankedStash({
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
      expect({
        risers: namedRanks(risers),
        fallers: namedRanks(fallers),
      }).toEqual({
        risers: top200("Riser"),
        fallers: top200("Faller"),
      });
    },
  );
});

test("answers the item asked for beyond the top 200 of its table as a row after them at its own rank, with its overview compared", async () => {
  const scenario = scenarioOf205RowsPerTable();

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answerFor = (day: number, item: StashItemId | undefined) =>
        rankedStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
            upTo: leagueDay(day),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item,
        });
      const dayOne = await answerFor(1, undefined);
      const askedOnDayTwo = async (name: string) => {
        const row = [...dayOne.risers, ...dayOne.fallers].find(
          ({ item }) => item.name === name,
        );
        if (row === undefined) throw new Error(`expected ${name} on Day 1`);
        const { risers, fallers, overview } = await answerFor(
          2,
          row.item.itemId,
        );
        return {
          risers: namedRanks(risers),
          fallers: namedRanks(fallers),
          overview,
        };
      };
      const opened = (name: string) =>
        expect.objectContaining({
          kind: "compared",
          item: expect.objectContaining({ name }),
        });

      expect({
        riser: await askedOnDayTwo("Riser 3"),
        faller: await askedOnDayTwo("Faller 3"),
      }).toEqual({
        riser: {
          risers: [...top200("Riser"), { name: "Riser 3", rank: 203 }],
          fallers: top200("Faller"),
          overview: opened("Riser 3"),
        },
        faller: {
          risers: top200("Riser"),
          fallers: [...top200("Faller"), { name: "Faller 3", rank: 203 }],
          overview: opened("Faller 3"),
        },
      });
    },
  );
});
