// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, test } from "vitest";
import { leagueDay } from "@/lib/economy/types";
import {
  detailsSchema,
  indexStateSchema,
  overviewSchema,
} from "@/lib/poe-ninja/schemas";
import { connectStore } from "@/lib/store/league-store";
import {
  currencyEconomy,
  indexStateLeague,
  leagueEconomy,
} from "@/test/factories/poe-ninja";
import { pricedDay } from "@/test/factories/priced-day";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

/** What poe.ninja answers for an item when it serves `day` alone, at `rate`, against the Core pair or only `pricedIn`. */
function answerFor(day: string, rate: number, pricedIn?: string) {
  const { Currency } = leagueEconomy("poe1", ["Currency"], {
    firstDay: day,
    dailyRatesByItem: { alch: [rate] },
  });
  const { pairs } = Currency.details["orb-of-alchemy"];
  return {
    kind: "fresh",
    value: detailsSchema.parse({
      pairs: pricedIn === undefined ? pairs : [{ ...pairs[0], id: pricedIn }],
    }),
    etag: null,
  } as const;
}

test("sync runs recording the same Exchange item at the same time, each with a day the others lack, store the days of all", async () => {
  const realm = "poe1";
  const type = "Currency";
  const at = new Date("2026-12-05T12:00:00Z");
  const {
    economyLeagues: [{ name }],
  } = indexStateSchema.parse({
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
  });
  const league = { realm, name } as const;
  const overview = overviewSchema.parse(
    leagueEconomy(realm, [type])[type].overview,
  );
  const [{ itemId }] = overview.items;

  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await store.recordListing({
      realm,
      leagues: [{ name, standing: "current" }],
      etag: null,
    });
    await store.recordOverview({
      league,
      type,
      answer: { kind: "fresh", value: overview, etag: null },
    });
    await store.recordDayZero({
      league,
      corePair: overview.corePair,
      dayZero: pricedDay("2026-12-01"),
    });
    await store.recordItem({
      league,
      type,
      itemId,
      answer: answerFor("2026-12-01", 10),
      at,
    });

    // One run per connection of the store's pool, enough of them that some always meet.
    const answered = Array.from({ length: 10 }, (_, run) => ({
      day: `2026-12-${String(run + 2).padStart(2, "0")}`,
      rate: 20 + run,
    }));
    await Promise.all(
      answered.map(({ day, rate }) =>
        store.recordItem({
          league,
          type,
          itemId,
          answer: answerFor(day, rate),
          at,
        }),
      ),
    );

    const inputs = await store.rankingInputs({
      league,
      type,
      throughDay: leagueDay(10),
      base: overview.corePair.primary,
    });
    if (inputs.kind !== "read")
      throw new Error(`expected ${name} to read, got ${inputs.kind}`);
    const item = inputs.items.find((ranked) => ranked.itemId === itemId);
    expect(item?.points.map(({ day, rate }) => ({ day, rate }))).toEqual([
      { day: "2026-12-01", rate: 10 },
      ...answered,
    ]);
  } finally {
    await store.close();
  }
});

test("sync runs recording different Exchange items at the same time, all priced in a currency never stored before, store the history of each", async () => {
  const realm = "poe1";
  const type = "Currency";
  const day = "2026-12-01";
  const at = new Date("2026-12-05T12:00:00Z");
  // Stored currencies outlive a test, so only an id of this run's own was never stored before.
  const newCurrency = `new-currency-${randomUUID()}`;
  const {
    economyLeagues: [{ name }],
  } = indexStateSchema.parse({
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
  });
  const league = { realm, name } as const;
  const priced = Array.from({ length: 10 }, (_, index) => ({
    id: `item-${index}`,
    rate: 10 + index,
  }));
  const served = currencyEconomy(realm, {
    extraItems: priced.map(({ id }) => ({ id, name: id, detailsId: id })),
  })[type].overview;
  const overview = overviewSchema.parse({
    ...served,
    core: { ...served.core, primary: newCurrency },
  });
  const recorded = priced.map(({ id, rate }) => {
    const item = overview.items.find(({ itemId }) => itemId === id);
    if (item === undefined) throw new Error(`expected ${id} to be listed`);
    return { itemId: item.itemId, rate };
  });

  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await store.recordListing({
      realm,
      leagues: [{ name, standing: "current" }],
      etag: null,
    });
    await store.recordOverview({
      league,
      type,
      answer: { kind: "fresh", value: overview, etag: null },
    });
    await store.recordDayZero({
      league,
      corePair: overview.corePair,
      dayZero: pricedDay(day),
    });
    // Opens the pool's connections, so no run finishes while the others are still connecting.
    await Promise.all(recorded.map(() => store.listingEtag({ realm })));

    await Promise.all(
      recorded.map(({ itemId, rate }) =>
        store.recordItem({
          league,
          type,
          itemId,
          answer: answerFor(day, rate, newCurrency),
          at,
        }),
      ),
    );

    const inputs = await store.rankingInputs({
      league,
      type,
      throughDay: leagueDay(0),
      base: overview.corePair.primary,
    });
    if (inputs.kind !== "read")
      throw new Error(`expected ${name} to read, got ${inputs.kind}`);
    expect(
      inputs.items.map(({ itemId, points }) => ({
        itemId,
        points: points.map(({ day, rate }) => ({ day, rate })),
      })),
    ).toEqual(
      recorded.map(({ itemId, rate }) => ({ itemId, points: [{ day, rate }] })),
    );
  } finally {
    await store.close();
  }
});
