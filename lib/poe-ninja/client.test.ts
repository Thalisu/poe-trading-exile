// @vitest-environment node
import { expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { createPoeNinjaClient, PoeNinjaError } from "@/lib/poe-ninja/client";
import {
  detailsSchema,
  indexStateSchema,
  overviewSchema,
} from "@/lib/poe-ninja/schemas";
import {
  indexStateLeague,
  leagueEconomy,
  stashOverview,
  type IndexState,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";

const realm = "poe1";

function isFragmentOverview(url: URL): boolean {
  return (
    url.pathname.endsWith("/overview") &&
    url.searchParams.get("type") === "Fragment"
  );
}

function oneLeagueScenario() {
  const economy = leagueEconomy(realm, REALM_TYPES[realm]);
  const indexState: IndexState = {
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
    buildLeagues: [],
  };
  const scenario: PoeNinjaScenario = {
    [realm]: { indexState, economies: { Covens: economy } },
  };
  return { scenario, indexState, economy };
}

/** `day` as the client reads it from the history of an exchange item priced on that day alone. */
function pricedDay(day: string) {
  const { Currency } = leagueEconomy(realm, ["Currency"], {
    firstDay: day,
    days: 1,
  });
  return detailsSchema.parse(Currency.details["divine-orb"]).pairs[0].points[0]
    .day;
}

test("several answers asked for at once reach poe.ninja one at a time, each at least one second after the previous one started, and each caller gets the answer served for its URL", async () => {
  const {
    scenario,
    indexState: servedIndexState,
    economy,
  } = oneLeagueScenario();
  const [league] = indexStateSchema.parse(servedIndexState).economyLeagues;
  const fragmentDetailsId = economy.Fragment.overview.items[0].detailsId;
  const [fragmentDetails] = overviewSchema
    .parse(economy.Fragment.overview)
    .items.filter(({ detailsId }) => detailsId === fragmentDetailsId);
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

  const answers = await Promise.all([
    client.indexState({ realm, etag: null }),
    client.overview({
      realm,
      league: league.name,
      type: "Currency",
      etag: null,
    }),
    client.overview({
      realm,
      league: league.name,
      type: "Fragment",
      etag: null,
    }),
    client.details({
      realm,
      league: league.name,
      type: "Fragment",
      detailsId: fragmentDetails.detailsId,
      etag: null,
    }),
  ]);

  const { requests } = poeNinja;
  expect(requests).toHaveLength(4);
  expect(requests.filter(({ inFlightAtStart }) => inFlightAtStart > 0)).toEqual(
    [],
  );
  const gaps = requests.slice(1).map(({ url, startedAt }, index) => ({
    url,
    gap: startedAt - requests[index].startedAt,
  }));
  expect(gaps.filter(({ gap }) => gap < 1000)).toEqual([]);
  expect(answers).toEqual([
    {
      kind: "fresh",
      value: indexStateSchema.parse(servedIndexState),
      etag: null,
    },
    {
      kind: "fresh",
      value: overviewSchema.parse(economy.Currency.overview),
      etag: null,
    },
    {
      kind: "fresh",
      value: overviewSchema.parse(economy.Fragment.overview),
      etag: null,
    },
    {
      kind: "fresh",
      value: detailsSchema.parse(economy.Fragment.details[fragmentDetailsId]),
      etag: null,
    },
  ]);
});

test.each([
  { status: 429, failures: 3 },
  { status: 503, failures: 2 },
])(
  "a request poe.ninja answers $status is retried after waits that start at two seconds and at least double, and the caller gets the answer of the retry that succeeds ($failures failures)",
  async ({ status, failures }) => {
    const {
      scenario,
      indexState: servedIndexState,
      economy,
    } = oneLeagueScenario();
    const [league] = indexStateSchema.parse(servedIndexState).economyLeagues;
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({
      scenario,
      clock,
      interruptions: [{ matches: isFragmentOverview, status, times: failures }],
    });
    const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

    const answer = await client.overview({
      realm,
      league: league.name,
      type: "Fragment",
      etag: null,
    });

    const attempts = poeNinja.requests.filter(({ url }) =>
      isFragmentOverview(new URL(url)),
    );
    expect(attempts).toHaveLength(failures + 1);
    const waits = attempts
      .slice(1)
      .map(({ startedAt }, index) => startedAt - attempts[index].startedAt);
    expect(waits[0]).toBeGreaterThanOrEqual(2000);
    const waitsThatDidNotDouble = waits
      .slice(1)
      .map((wait, index) => ({ previous: waits[index], wait }))
      .filter(({ previous, wait }) => wait < 2 * previous);
    expect(waitsThatDidNotDouble).toEqual([]);
    expect(answer).toEqual({
      kind: "fresh",
      value: overviewSchema.parse(economy.Fragment.overview),
      etag: null,
    });
  },
);

const retryAfterStart = Date.parse("2026-12-05T12:00:00Z");

test.each([
  {
    form: "delta-seconds",
    status: 429,
    retryAfter: "30",
    earliestRetry: (failedAttemptStartedAt: number) =>
      failedAttemptStartedAt + 30_000,
  },
  {
    form: "HTTP-date",
    status: 503,
    retryAfter: new Date(retryAfterStart + 45_000).toUTCString(),
    earliestRetry: () => retryAfterStart + 45_000,
  },
])(
  "a $status answer whose Retry-After names a wait in $form form is retried no earlier than that wait, and the caller gets the answer of the retry",
  async ({ status, retryAfter, earliestRetry }) => {
    const {
      scenario,
      indexState: servedIndexState,
      economy,
    } = oneLeagueScenario();
    const [league] = indexStateSchema.parse(servedIndexState).economyLeagues;
    const clock = fakeClock(retryAfterStart);
    const poeNinja = fakePoeNinjaFetch({
      scenario,
      clock,
      interruptions: [
        {
          matches: isFragmentOverview,
          status,
          headers: { "retry-after": retryAfter },
          times: 1,
        },
      ],
    });
    const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

    const answer = await client.overview({
      realm,
      league: league.name,
      type: "Fragment",
      etag: null,
    });

    const attempts = poeNinja.requests.filter(({ url }) =>
      isFragmentOverview(new URL(url)),
    );
    expect(attempts).toHaveLength(2);
    expect(attempts[1].startedAt).toBeGreaterThanOrEqual(
      earliestRetry(attempts[0].startedAt),
    );
    expect(answer).toEqual({
      kind: "fresh",
      value: overviewSchema.parse(economy.Fragment.overview),
      etag: null,
    });
  },
);

test("a request poe.ninja keeps answering 503 is given up after six attempts, and the caller gets an exhausted PoeNinjaError naming the URL, the status and the attempts", async () => {
  const { scenario, indexState: servedIndexState } = oneLeagueScenario();
  const [league] = indexStateSchema.parse(servedIndexState).economyLeagues;
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [{ matches: isFragmentOverview, status: 503, times: 50 }],
  });
  const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

  const failure = await client
    .overview({ realm, league: league.name, type: "Fragment", etag: null })
    .then(
      () => null,
      (error: unknown) => error,
    );

  const attempts = poeNinja.requests.filter(({ url }) =>
    isFragmentOverview(new URL(url)),
  );
  expect(attempts).toHaveLength(6);
  expect(failure).toBeInstanceOf(PoeNinjaError);
  expect(failure).toMatchObject({
    failure: {
      kind: "exhausted",
      url: attempts[0].url,
      status: 503,
      attempts: 6,
    },
  });
});

test("an overview whose lines list an item its items do not, is rejected with a PoeNinjaError naming that line instead of being returned", async () => {
  const { indexState: servedIndexState, economy } = oneLeagueScenario();
  const [league] = indexStateSchema.parse(servedIndexState).economyLeagues;
  const served = economy.Fragment.overview;
  const [orphanLine] = served.lines;
  const malformedScenario: PoeNinjaScenario = {
    [realm]: {
      indexState: servedIndexState,
      economies: {
        Covens: {
          ...economy,
          Fragment: {
            ...economy.Fragment,
            overview: {
              ...served,
              items: served.items.filter(({ id }) => id !== orphanLine.id),
            },
          },
        },
      },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario: malformedScenario, clock });
  const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

  const failure = await client
    .overview({ realm, league: league.name, type: "Fragment", etag: null })
    .then(
      () => null,
      (error: unknown) => error,
    );

  expect(failure).toBeInstanceOf(PoeNinjaError);
  expect(failure).toMatchObject({
    message: expect.stringContaining(
      `line ${orphanLine.id} has no items entry`,
    ),
  });
});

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
