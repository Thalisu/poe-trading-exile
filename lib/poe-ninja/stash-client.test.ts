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
    realm: "poe1",
    type: "UniqueWeapon",
    served: [
      {
        id: 129648,
        name: "The Golden Charlatan",
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
        baseType: "Lion Sword",
        links: 6,
        levelRequired: 65,
      },
      {
        id: 129640,
        name: "The Golden Charlatan",
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
        baseType: "Lion Sword",
        levelRequired: 65,
      },
      {
        id: 130211,
        name: "Foulborn Quill Rain",
        image: "/gen/image/cc33/dd44/QuillRain.png",
        baseType: "Short Bow",
        variant: "Mana Bow",
        links: 6,
        levelRequired: 5,
      },
      {
        id: 23105,
        name: "Animosity",
        baseType: "Blunt Arrow Quiver",
        levelRequired: 60,
      },
    ],
    listed: [
      {
        itemId: "129648",
        name: "The Golden Charlatan",
        variant: "6 links",
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
      },
      {
        itemId: "129640",
        name: "The Golden Charlatan",
        variant: null,
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
      },
      {
        itemId: "130211",
        name: "Foulborn Quill Rain",
        variant: "Mana Bow, 6 links",
        image: "/gen/image/cc33/dd44/QuillRain.png",
      },
      { itemId: "23105", name: "Animosity", variant: null, image: null },
    ],
  },
  {
    realm: "poe1",
    type: "BaseType",
    served: [
      {
        id: 4401,
        name: "Onyx Amulet",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
        variant: "Warlord",
        levelRequired: 83,
      },
      {
        id: 4404,
        name: "Onyx Amulet",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
        variant: "Warlord",
        levelRequired: 86,
      },
    ],
    listed: [
      {
        itemId: "4401",
        name: "Onyx Amulet",
        variant: "Warlord, level 83",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
      },
      {
        itemId: "4404",
        name: "Onyx Amulet",
        variant: "Warlord, level 86",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
      },
    ],
  },
  {
    realm: "poe2",
    type: "UniqueWeapons",
    served: [
      {
        id: 730,
        name: "Runeseeker's Call",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
        baseType: "Runic Fork",
        levelRequired: 90,
      },
      {
        id: 731,
        name: "Runeseeker's Call",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
        baseType: "Runemastered Runic Fork",
        levelRequired: 90,
      },
      {
        id: 512,
        name: "Belmund's Bane",
        image: "/gen/image/5e6f/7a8b/BelmundsBane.png",
        baseType: "Slicing Knife",
        levelRequired: 72,
      },
    ],
    listed: [
      {
        itemId: "730",
        name: "Runeseeker's Call",
        variant: "Runic Fork",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
      },
      {
        itemId: "731",
        name: "Runeseeker's Call",
        variant: "Runemastered Runic Fork",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
      },
      {
        itemId: "512",
        name: "Belmund's Bane",
        variant: null,
        image: "/gen/image/5e6f/7a8b/BelmundsBane.png",
      },
    ],
  },
] as const)(
  "a stash type's overview answers every item poe.ninja lists with its name and image, each separately priced variant as an item of its own carrying its variant, and an item priced as one carrying none ($realm $type)",
  async ({ realm, type, served, listed }) => {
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
          Covens: { [type]: { overview: stashOverview(realm, served) } },
        },
      },
    };
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({ scenario, clock });
    const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

    const answer = await client.stashOverview({
      league: { realm, name },
      type,
      etag: null,
    });

    expect(answer).toEqual({
      kind: "fresh",
      value: expect.objectContaining({ items: listed }),
      etag: null,
    });
  },
);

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
