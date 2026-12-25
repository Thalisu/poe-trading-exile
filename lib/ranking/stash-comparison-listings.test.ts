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

const realm = "poe1";
const type = "UniqueWeapon";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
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
