// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { averageListings, leagueDay } from "@/lib/economy/types";
import { readStash } from "@/lib/ranking/stash-ranking";
import { switchingStashHistory } from "@/test/factories/stash";
import { stashLeagueScenario } from "@/test/factories/stash-leagues";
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
