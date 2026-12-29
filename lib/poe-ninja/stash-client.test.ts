// @vitest-environment node
import { expect, test } from "vitest";
import { createPoeNinjaClient, PoeNinjaError } from "@/lib/poe-ninja/client";
import { indexStateSchema } from "@/lib/poe-ninja/schemas";
import {
  indexStateLeague,
  type IndexState,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { stashOverview } from "@/test/factories/stash";
import { pricedDay } from "@/test/factories/priced-day";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";

const realm = "poe1";

test.each([
  {
    served: "a PoE 1 type answers chaos",
    realm: "poe1",
    type: "UniqueWeapon",
    overview: stashOverview("poe1", [{ id: 23105, name: "Animosity" }]),
    outcome: {
      kind: "fresh",
      value: {
        pricedIn: "chaos",
        items: [{ itemId: "23105", name: "Animosity" }],
      },
    },
  },
  {
    served: "a PoE 2 type priced in divine answers divine",
    realm: "poe2",
    type: "UniqueWeapons",
    overview: stashOverview("poe2", [{ id: 512, name: "Belmund's Bane" }], {
      poe2PricedIn: "divine",
    }),
    outcome: {
      kind: "fresh",
      value: {
        pricedIn: "divine",
        items: [{ itemId: "512", name: "Belmund's Bane" }],
      },
    },
  },
  {
    served: "a PoE 2 type priced in exalted answers exalted",
    realm: "poe2",
    type: "UniqueWeapons",
    overview: stashOverview("poe2", [{ id: 512, name: "Belmund's Bane" }], {
      poe2PricedIn: "exalted",
    }),
    outcome: {
      kind: "fresh",
      value: {
        pricedIn: "exalted",
        items: [{ itemId: "512", name: "Belmund's Bane" }],
      },
    },
  },
  {
    served: "a PoE 2 type with no items and no currency answers neither",
    realm: "poe2",
    type: "UniqueWeapons",
    overview: stashOverview("poe2", [], { poe2PricedIn: null }),
    outcome: { kind: "fresh", value: { pricedIn: null, items: [] } },
  },
  {
    served: "a PoE 2 type with items but no currency is rejected",
    realm: "poe2",
    type: "UniqueWeapons",
    overview: stashOverview("poe2", [{ id: 512, name: "Belmund's Bane" }], {
      poe2PricedIn: null,
    }),
    outcome: {
      name: "PoeNinjaError",
      failure: {
        kind: "schema",
        url: "https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=Covens&type=UniqueWeapons",
      },
    },
  },
] as const)(
  "a stash type's overview answers the currency its items are priced in now: $served",
  async ({ realm, type, overview, outcome }) => {
    const indexState: IndexState = {
      economyLeagues: [indexStateLeague(realm, "Covens")],
      oldEconomyLeagues: [],
      buildLeagues: [],
    };
    const [{ name }] = indexStateSchema.parse(indexState).economyLeagues;
    const scenario: PoeNinjaScenario = {
      [realm]: {
        indexState,
        economies: {},
        stash: { Covens: { [type]: { overview } } },
      },
    };
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({ scenario, clock });
    const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

    const settled = await client
      .stashOverview({ league: { realm, name }, type, etag: null })
      .catch((error: unknown) => error);

    expect(settled).toMatchObject(outcome);
  },
);

test.each([
  {
    answered: "a current League's uncached answer",
    realm: "poe1",
    type: "UniqueWeapon",
    lastDay: null,
    headers: { date: "Thu, 03 Dec 2026 00:10:00 GMT" },
    days: ["2026-11-29", "2026-12-02", "2026-12-03"],
  },
  {
    answered:
      "a current League's cached answer, generated before the UTC midnight it was served after",
    realm: "poe2",
    type: "UniqueWeapons",
    lastDay: null,
    headers: { date: "Thu, 03 Dec 2026 00:10:00 GMT", age: "1800" },
    days: ["2026-11-28", "2026-12-01", "2026-12-02"],
  },
  {
    answered: "an ended League's answer",
    realm: "poe1",
    type: "UniqueWeapon",
    lastDay: "2026-10-02",
    headers: { date: "Thu, 03 Dec 2026 00:10:00 GMT", age: "1800" },
    days: ["2026-09-28", "2026-10-01", "2026-10-02"],
  },
] as const)(
  "a Stash item's history answers one point per day poe.ninja priced it, on the calendar day it was priced whatever the run's clock reads, with its rate as served and its listing count ($answered)",
  async ({ realm, type, lastDay, headers, days }) => {
    const listed = [indexStateLeague(realm, "Covens")];
    const indexState: IndexState = {
      economyLeagues: lastDay === null ? listed : [],
      oldEconomyLeagues: lastDay === null ? [] : listed,
      buildLeagues: [],
    };
    const { economyLeagues, oldEconomyLeagues } =
      indexStateSchema.parse(indexState);
    const [{ name }] = [...economyLeagues, ...oldEconomyLeagues];
    const overview = stashOverview(realm, [
      { id: 129648, name: "The Golden Charlatan" },
    ]);
    const scenario: PoeNinjaScenario = {
      [realm]: {
        indexState,
        economies: {},
        stash: {
          Covens: {
            [type]: {
              overview,
              histories: {
                "129648": [
                  { count: 166, value: 0.0385, daysAgo: 4 },
                  { count: 12, value: 0.05, daysAgo: 1 },
                  { count: 7, value: 142.5, daysAgo: 0 },
                ],
              },
            },
          },
        },
      },
    };
    const clock = fakeClock(Date.parse("2026-12-06T12:00:00Z"));
    const poeNinja = fakePoeNinjaFetch({
      scenario,
      clock,
      stashHistoryHeaders: headers,
    });
    const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });
    const listing = await client.stashOverview({
      league: { realm, name },
      type,
      etag: null,
    });
    if (listing.kind !== "fresh")
      throw new Error("the stash overview was not answered fresh");
    const [{ itemId }] = listing.value.items;

    const answer = await client.stashHistory({
      league: { realm, name },
      type,
      itemId,
      lastDay: lastDay === null ? null : pricedDay(lastDay),
      etag: null,
    });

    expect(answer).toEqual({
      kind: "fresh",
      value: [
        { day: days[0], rate: 0.0385, listings: 166 },
        { day: days[1], rate: 0.05, listings: 12 },
        { day: days[2], rate: 142.5, listings: 7 },
      ],
      etag: null,
    });
  },
);

test("a Stash item's history that poe.ninja prices at 0 on some days answers no point for those days and keeps the points of every other day", async () => {
  const indexState: IndexState = {
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
    buildLeagues: [],
  };
  const [{ name }] = indexStateSchema.parse(indexState).economyLeagues;
  const type = "UniqueWeapon";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState,
      economies: {},
      stash: {
        Covens: {
          [type]: {
            overview: stashOverview(realm, [
              { id: 129648, name: "The Golden Charlatan" },
            ]),
            histories: {
              "129648": [
                { count: 1, value: 1, daysAgo: 33 },
                { count: 1, value: 0, daysAgo: 27 },
                { count: 1, value: 0, daysAgo: 26 },
                { count: 1, value: 70, daysAgo: 15 },
              ],
            },
          },
        },
      },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    stashHistoryHeaders: { date: "Thu, 03 Dec 2026 00:10:00 GMT" },
  });
  const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });
  const listing = await client.stashOverview({
    league: { realm, name },
    type,
    etag: null,
  });
  if (listing.kind !== "fresh")
    throw new Error("the stash overview was not answered fresh");
  const [{ itemId }] = listing.value.items;

  const answer = await client.stashHistory({
    league: { realm, name },
    type,
    itemId,
    lastDay: null,
    etag: null,
  });

  expect(answer).toEqual({
    kind: "fresh",
    value: [
      { day: "2026-10-31", rate: 1, listings: 1 },
      { day: "2026-11-18", rate: 70, listings: 1 },
    ],
    etag: null,
  });
});

test("a stash type poe.ninja answers as unknown is rejected with a PoeNinjaError naming the request, while a known type with no items answers an empty list", async () => {
  const indexState: IndexState = {
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
    buildLeagues: [],
  };
  const [{ name }] = indexStateSchema.parse(indexState).economyLeagues;
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState,
      economies: {},
      stash: {
        Covens: { UniqueWeapon: { overview: stashOverview(realm, []) } },
      },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

  const known = await client.stashOverview({
    league: { realm, name },
    type: "UniqueWeapon",
    etag: null,
  });
  const failure = await client
    .stashOverview({ league: { realm, name }, type: "BaseType", etag: null })
    .then(
      () => null,
      (error: unknown) => error,
    );

  expect(known).toEqual({
    kind: "fresh",
    value: expect.objectContaining({ items: [] }),
    etag: null,
  });
  const unknownTypeUrl =
    "https://poe.ninja/poe1/api/economy/stash/current/item/overview?league=Covens&type=BaseType";
  expect(failure).toBeInstanceOf(PoeNinjaError);
  expect(failure).toMatchObject({
    message: expect.stringContaining(unknownTypeUrl),
    failure: { kind: "http", url: unknownTypeUrl, status: 404 },
  });
});
