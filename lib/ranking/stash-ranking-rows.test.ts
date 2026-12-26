// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import {
  averageListings,
  leagueDay,
  type StashItemId,
} from "@/lib/economy/types";
import {
  namedRanks,
  scenarioOf205RowsPerTable,
  stashLeaguesScenario,
  top200,
} from "@/test/factories/stash-leagues";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { rankedStash } from "@/test/helpers/ranked-stash";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";
import { pricedStashHistory } from "@/test/factories/stash";

const realm = "poe1";
const type = "UniqueWeapon";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

// 60 s: passing the 200 rows a table answers takes 410 items, each synced and stored in its own transaction. That
// seeding alone nears Vitest's default 5 s, which cut the test at random.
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
}, 60_000);

// 60 s: passing the 200 rows a table answers takes 410 items, each synced and stored in its own transaction. That
// seeding alone nears Vitest's default 5 s, which cut the test at random.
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
}, 60_000);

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
