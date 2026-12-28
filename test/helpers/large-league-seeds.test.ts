// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { byHistoryKey } from "@/test/factories/served-history";
import { seedCovensOf300Items } from "@/test/helpers/large-league-seeds";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { storedHistory } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("seedCovensOf300Items stores 100 consecutive days from Day 0 in pair divine for every item except divine itself", async () => {
  const [type] = REALM_TYPES.poe1;

  await seedCovensOf300Items({ type, alsoPricedInDivine: ["chaos"] });

  const pricedItems = [
    { itemId: "chaos", dayZeroRate: 1 },
    ...Array.from({ length: 300 }, (_, index) => ({
      itemId: `item-${index + 1}`,
      dayZeroRate: index + 2,
    })),
  ];
  const expected = pricedItems.flatMap(({ itemId, dayZeroRate }) =>
    Array.from({ length: 100 }, (_, day) => ({
      itemId,
      pair: "divine",
      day: new Date(Date.parse("2026-01-01") + day * 86_400_000)
        .toISOString()
        .slice(0, 10),
      rate: dayZeroRate + day,
      volume: 10,
    })),
  );
  const stored = await storedHistory({ realm: "poe1", name: "Covens" });
  expect(stored.sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
}, 60000);
