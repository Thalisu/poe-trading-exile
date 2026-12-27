// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readRanking } from "@/lib/ranking/ranking";
import {
  currencyEconomy,
  indexStateLeague,
  leagueEconomy,
  typeEconomy,
  type PoeNinjaScenario,
  type Realm,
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

test("converts every rate to the Base currency through the Pivot currency with same-day rates, never through a direct pair the item holds with the Base currency", async () => {
  const realm: Realm = "poe1";
  const type = "Fossil";
  const divineInChaos = [100, 150, 200];
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], {
            dailyRatesByItem: { divine: divineInChaos },
          }),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              divine: divineInChaos,
              "fossil-first": {
                byPair: { chaos: [10, 30, 40], divine: [0.5, 0.6, 0.7] },
              },
            },
          }),
        },
      },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [] },
          upTo: leagueDay(2),
          lowVolume: "shown",
          volumeFloor: volume(0),
        },
      });

      expect(answer.kind).toBe("ranked");
      if (answer.kind !== "ranked") return;
      const row = [...answer.risers, ...answer.fallers].find(
        ({ item }) => item.itemId === "fossil-first",
      );
      expect({
        change: row?.change,
        series: row?.series.map((point) =>
          point.kind === "rate" ? point.rate : point.kind,
        ),
      }).toEqual({
        change: expect.closeTo(1),
        series: [expect.closeTo(0.1), expect.closeTo(0.2), expect.closeTo(0.2)],
      });
    },
  );
});

test("answers every Change, sparkline rate and table of a League in the Base currency the query names, so switching from Divine to Chaos recomputes them in chaos", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const chaosInDivine = [0.01, 0.02, 0.005];
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], {
            dailyRatesByItem: { chaos: chaosInDivine },
          }),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              chaos: chaosInDivine,
              "runes-first": [1, 1.5, 0.8],
              "runes-second": [1, 1.2, 1.5],
            },
          }),
        },
      },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const tablesIn = async (base: "divine" | "chaos") => {
        const answer = await readRanking({
          reader,
          query: {
            realm,
            base,
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
            upTo: leagueDay(2),
            lowVolume: "shown",
            volumeFloor: volume(0),
          },
        });
        if (answer.kind !== "ranked") return answer;
        const rowsOf = (rows: typeof answer.risers) =>
          rows.map(({ item, rank, change, series }) => ({
            itemId: item.itemId,
            rank,
            change,
            series: series.map((point) =>
              point.kind === "rate" ? point.rate : point.kind,
            ),
          }));
        return {
          risers: rowsOf(answer.risers),
          fallers: rowsOf(answer.fallers),
        };
      };

      expect({
        divine: await tablesIn("divine"),
        chaos: await tablesIn("chaos"),
      }).toEqual({
        divine: {
          risers: [
            {
              itemId: "runes-second",
              rank: 1,
              change: expect.closeTo(0.5),
              series: [
                expect.closeTo(1),
                expect.closeTo(1.2),
                expect.closeTo(1.5),
              ],
            },
          ],
          fallers: [
            {
              itemId: "runes-first",
              rank: 1,
              change: expect.closeTo(-0.2),
              series: [
                expect.closeTo(1),
                expect.closeTo(1.5),
                expect.closeTo(0.8),
              ],
            },
          ],
        },
        chaos: {
          risers: [
            {
              itemId: "runes-second",
              rank: 1,
              change: expect.closeTo(2),
              series: [
                expect.closeTo(100),
                expect.closeTo(60),
                expect.closeTo(300),
              ],
            },
            {
              itemId: "runes-first",
              rank: 2,
              change: expect.closeTo(0.6),
              series: [
                expect.closeTo(100),
                expect.closeTo(75),
                expect.closeTo(160),
              ],
            },
          ],
          fallers: [],
        },
      });
    },
  );
});

test("answers that the Exalted Orb history is not synced for the Rank by League in place of its tables when Exalted is the Base currency and that PoE 1 League has not synced it", async () => {
  const realm: Realm = "poe1";
  const type = "Fossil";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Dawn: leagueEconomy(realm, REALM_TYPES[realm]) },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answerIn = (base: "divine" | "exalted") =>
        readRanking({
          reader,
          query: {
            realm,
            base,
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
            upTo: leagueDay(2),
            lowVolume: "shown",
            volumeFloor: volume(0),
          },
        });
      const inDivine = await answerIn("divine");
      const rankedInDivine =
        inDivine.kind === "ranked"
          ? [...inDivine.risers, ...inDivine.fallers]
              .map(({ item }) => item.itemId)
              .sort()
          : inDivine;

      expect({
        divine: rankedInDivine,
        exalted: await answerIn("exalted"),
      }).toEqual({
        divine: ["fossil-first", "fossil-second"],
        exalted: { kind: "base-unsynced", league: "Dawn", base: "exalted" },
      });
    },
  );
});

test("answers that the Exalted Orb history is not synced for another selected PoE 1 League on its reach and on every chip for it, while the Rank by League is ranked", async () => {
  const realm: Realm = "poe1";
  const type = "Fossil";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [indexStateLeague(realm, "Ember")],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...currencyEconomy(realm, {
            extraItems: [
              { id: "exalted", name: "Exalted Orb", detailsId: "exalted-orb" },
            ],
          }),
        },
        Ember: leagueEconomy(realm, REALM_TYPES[realm]),
      },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember"] },
    async ({ reader, leagues: [dawn, ember] }) => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "exalted",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [ember] },
          upTo: leagueDay(2),
          lowVolume: "shown",
          volumeFloor: volume(0),
        },
      });

      expect(answer.kind).toBe("ranked");
      if (answer.kind !== "ranked") return;
      expect({
        leagues: answer.leagues,
        rows: [...answer.risers, ...answer.fallers]
          .map(({ item, chips }) => ({ itemId: item.itemId, chips }))
          .sort((left, right) => left.itemId.localeCompare(right.itemId)),
      }).toEqual({
        leagues: [
          { league: "Dawn", reach: { kind: "full" } },
          { league: "Ember", reach: { kind: "base-unsynced" } },
        ],
        rows: [
          {
            itemId: "fossil-first",
            chips: [{ kind: "base-unsynced", league: "Ember" }],
          },
          {
            itemId: "fossil-second",
            chips: [{ kind: "base-unsynced", league: "Ember" }],
          },
        ],
      });
    },
  );
});

test("ranks the Pivot currency itself in the Currency ranking of another Base currency, at the inverse of the Base currency's same-day rate and with the volume the Base currency traded against the Pivot", async () => {
  const realm: Realm = "poe2";
  const type = "Currency";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: leagueEconomy(realm, REALM_TYPES[realm], {
          dailyRatesByItem: {
            chaos: { rates: [0.01, 0.02, 0.005], volumes: [100, 200, 300] },
          },
        }),
      },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "chaos",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [] },
          upTo: leagueDay(2),
          lowVolume: "hidden",
          volumeFloor: volume(50),
        },
      });

      expect(answer.kind).toBe("ranked");
      if (answer.kind !== "ranked") return;
      const divineIn = (rows: typeof answer.risers) =>
        rows
          .filter(({ item }) => item.itemId === "divine")
          .map(({ item, change, series, start, mark, volume }) => ({
            name: item.name,
            change,
            series,
            start,
            mark,
            volume,
          }));
      expect({
        risers: divineIn(answer.risers),
        fallers: divineIn(answer.fallers),
      }).toEqual({
        risers: [
          {
            name: "Divine Orb",
            change: expect.closeTo(1),
            series: [
              { kind: "rate", day: 0, rate: expect.closeTo(100) },
              { kind: "rate", day: 1, rate: expect.closeTo(50) },
              { kind: "rate", day: 2, rate: expect.closeTo(200) },
            ],
            start: { kind: "day-zero" },
            mark: { kind: "normal" },
            volume: expect.closeTo(200),
          },
        ],
        fallers: [],
      });
    },
  );
});
