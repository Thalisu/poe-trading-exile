// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import { dawnScenario } from "@/test/factories/stash-leagues";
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

test("hides Stash items averaging under 10 listings a day over the Window by default and keeps an item averaging exactly 10", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: [
      {
        id: 1001,
        name: "Riser just under the floor",
        chaosPrices: [100, 200, 300, 500, 500],
        listings: [9, 10, 10, 10, 500],
      },
      {
        id: 1002,
        name: "Riser at the floor",
        chaosPrices: [100, 150, 180, 200, 200],
        listings: [7, 13, 8, 12, 1],
      },
      {
        id: 1003,
        name: "Faller just under the floor",
        chaosPrices: [100, 60, 30, 10, 10],
        listings: [10, 10, 10, 9, 500],
      },
      {
        id: 1004,
        name: "Faller at the floor",
        chaosPrices: [100, 90, 70, 50, 50],
        listings: [12, 8, 13, 7, 1],
      },
    ],
  });

  await withSyncedLeagues(
    { realm: "poe1", scenario, leagues: ["Dawn"] },
    async ({ reader }) => {
      const { query, item } = await readStashSelection({
        reader,
        realm: "poe1",
        params: {},
      });
      const { risers, fallers } = await rankedStash({ reader, query, item });

      expect({
        risers: risers.map((row) => row.item.name),
        fallers: fallers.map((row) => row.item.name),
      }).toEqual({
        risers: ["Riser at the floor"],
        fallers: ["Faller at the floor"],
      });
    },
  );
});
