// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { averageListings, leagueDay } from "@/lib/economy/types";
import { readStash } from "@/lib/ranking/stash-ranking";
import { dawnScenario } from "@/test/factories/stash-leagues";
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
