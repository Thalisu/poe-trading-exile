// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import {
  averageListings,
  leagueDay,
  type StashItemId,
} from "@/lib/economy/types";
import { pricedStashHistory } from "@/test/factories/stash";
import { stashLeaguesScenario } from "@/test/factories/stash-leagues";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { rankedStash } from "@/test/helpers/ranked-stash";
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
