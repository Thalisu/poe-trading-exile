// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  type StashTypeEconomy,
} from "@/test/factories/stash";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutStashHistoryRequest,
  fakePoeNinjaFetch,
  type Interruption,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stash-history";
import {
  runExchangeSync,
  runStashSync,
  syncExchangeThenStash,
} from "@/test/helpers/sync-runs";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test.each<{
  realm: Realm;
  pair: string;
  name: string;
  missingType: string;
}>([
  {
    realm: "poe1",
    pair: "chaos",
    name: "Covens",
    missingType: "UniqueArmour",
  },
  {
    realm: "poe2",
    pair: "divine",
    name: "Runes of Aldur",
    missingType: "UniqueArmours",
  },
])(
  "a $realm League with a listed Stash item whose history poe.ninja answers 404 still finishes its first Stash pass, with every other item's history stored",
  async ({ realm, pair, name, missingType }) => {
    const lastDay = "2026-12-05";
    const missingItemId = "2002";
    const listed = leagueStashEconomy(realm, STASH_TYPES[realm], {
      extraItemsByType: {
        [missingType]: [{ id: 90001, name: "Fourth Armour" }],
      },
    });
    const { overview, histories = {} } = listed[missingType];
    expect(overview.lines.map(({ id }) => String(id))).toContain(missingItemId);
    const stash: Record<string, StashTypeEconomy> = {
      ...listed,
      [missingType]: {
        overview,
        histories: Object.fromEntries(
          Object.entries(histories).filter(
            ([itemId]) => itemId !== missingItemId,
          ),
        ),
      },
    };

    await syncExchangeThenStash({
      realm,
      scenario: {
        [realm]: {
          indexState: {
            economyLeagues: [indexStateLeague(realm, name)],
            oldEconomyLeagues: [],
            buildLeagues: [],
          },
          economies: {
            [name]: leagueEconomy(realm, REALM_TYPES[realm], {
              firstDay: "2026-12-03",
              days: 3,
            }),
          },
          stash: { [name]: stash },
        },
      },
      at: `${lastDay}T12:00:00Z`,
    });

    const stored = await storedStashHistory({ realm, name });
    expect(stored.sort(byHistoryKey)).toEqual(
      servedStashHistory(stash, { pair, countedFrom: lastDay }).sort(
        byHistoryKey,
      ),
    );
    const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      const states = await store.stashStates({ realms: [realm] });
      expect(
        states.map(({ league, pass }) => ({
          name: league.name,
          pass: pass.kind,
        })),
      ).toEqual([{ name, pass: "complete" }]);
    } finally {
      await store.close();
    }
  },
);

test.each<{
  realm: Realm;
  pair: string;
  failing: string;
  other: string;
  failingType: string;
  failingItemId: string;
  fourthItemId: number;
}>([
  {
    realm: "poe1",
    pair: "chaos",
    failing: "Covens",
    other: "Keepers",
    failingType: "BaseType",
    failingItemId: "22002",
    fourthItemId: 22004,
  },
  {
    realm: "poe2",
    pair: "divine",
    failing: "HC Runes of Aldur",
    other: "Runes of Aldur",
    failingType: "PrecursorTablets",
    failingItemId: "9002",
    fourthItemId: 9004,
  },
])(
  "a $realm Stash item whose history request is always rejected stays pending, while the run stores every other item of its League and the whole of the next League, then rejects",
  async ({
    realm,
    pair,
    failing,
    other,
    failingType,
    failingItemId,
    fourthItemId,
  }) => {
    const lastDay = "2026-12-05";
    // PoE 2 settles a day's currency only when two items agree on it: the fourth item keeps two on each day without the failing one.
    const failingStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      rate: 10,
      extraItemsByType: {
        [failingType]: [{ id: fourthItemId, name: `Fourth ${failingType}` }],
      },
    });
    const otherStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      rate: 7,
    });
    expect(Object.keys(failingStash[failingType].histories ?? {})).toContain(
      failingItemId,
    );
    const economy = leagueEconomy(realm, REALM_TYPES[realm], {
      firstDay: "2026-12-03",
      days: 3,
    });

    await expect(
      syncExchangeThenStash({
        realm,
        scenario: {
          [realm]: {
            indexState: {
              economyLeagues: [failing, other].map((name) =>
                indexStateLeague(realm, name),
              ),
              oldEconomyLeagues: [],
              buildLeagues: [],
            },
            economies: { [failing]: economy, [other]: economy },
            stash: { [failing]: failingStash, [other]: otherStash },
          },
        },
        at: `${lastDay}T12:00:00Z`,
        interruptions: [
          {
            ...cutStashHistoryRequest({
              league: failing,
              type: failingType,
              itemId: failingItemId,
            }),
            times: Number.POSITIVE_INFINITY,
          },
        ],
      }),
    ).rejects.toThrow(PoeNinjaError);

    const storedFailing = await storedStashHistory({ realm, name: failing });
    expect(storedFailing.sort(byHistoryKey)).toEqual(
      servedStashHistory(failingStash, { pair, countedFrom: lastDay })
        .filter(({ itemId }) => itemId !== failingItemId)
        .sort(byHistoryKey),
    );
    const storedOther = await storedStashHistory({ realm, name: other });
    expect(storedOther.sort(byHistoryKey)).toEqual(
      servedStashHistory(otherStash, { pair, countedFrom: lastDay }).sort(
        byHistoryKey,
      ),
    );

    const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      const states = await store.stashStates({ realms: [realm] });
      expect(
        states.map(({ league, pass }) => ({
          name: league.name,
          pass: pass.kind,
        })),
      ).toEqual([
        { name: failing, pass: "running" },
        { name: other, pass: "complete" },
      ]);
      const pending = await store.pendingStashItems({
        league: states[0].league,
      });
      expect(
        pending.map(({ type, items }) => ({
          type,
          itemIds: items.map(({ itemId }) => itemId),
        })),
      ).toEqual([{ type: failingType, itemIds: [failingItemId] }]);
    } finally {
      await store.close();
    }
  },
  60_000,
);

test("a League whose overview request of one stash type is always rejected begins no Stash pass, while the run stores the whole of the next League, then rejects", async () => {
  const failing = { realm: "poe1", name: "Covens" } as const;
  const other = { realm: "poe1", name: "Keepers" } as const;
  const lastDay = "2026-12-05";
  const otherStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, { rate: 7 });
  const economy = leagueEconomy("poe1", REALM_TYPES.poe1, {
    firstDay: "2026-12-03",
    days: 3,
  });

  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: {
        poe1: {
          indexState: {
            economyLeagues: [failing, other].map(({ name }) =>
              indexStateLeague("poe1", name),
            ),
            oldEconomyLeagues: [],
            buildLeagues: [],
          },
          economies: { [failing.name]: economy, [other.name]: economy },
          stash: {
            [failing.name]: leagueStashEconomy("poe1", STASH_TYPES.poe1, {
              rate: 10,
            }),
            [other.name]: otherStash,
          },
        },
      },
      at: `${lastDay}T12:00:00Z`,
      interruptions: [
        {
          matches: (url) =>
            url.pathname.endsWith("/stash/current/item/overview") &&
            url.searchParams.get("league") === failing.name &&
            url.searchParams.get("type") === "UniqueMap",
          status: 403,
          times: Number.POSITIVE_INFINITY,
        },
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const storedOther = await storedStashHistory(other);
  expect(storedOther.sort(byHistoryKey)).toEqual(
    servedStashHistory(otherStash, {
      pair: "chaos",
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );
  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const states = await store.stashStates({ realms: ["poe1"] });
    expect(
      states.map(({ league, pass }) => ({
        name: league.name,
        pass: pass.kind,
      })),
    ).toEqual([
      { name: failing.name, pass: "unstarted" },
      { name: other.name, pass: "complete" },
    ]);
  } finally {
    await store.close();
  }
}, 60_000);

test("a PoE 2 run in which every Stash history request fails leaves nothing settled, so the next run stores every item's history with every day and its currency", async () => {
  const league = { realm: "poe2", name: "Runes of Aldur" } as const;
  const lastDay = "2026-12-05";
  const stash = leagueStashEconomy("poe2", STASH_TYPES.poe2, { days: 8 });
  const scenario: PoeNinjaScenario = {
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", league.name)],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        [league.name]: leagueEconomy("poe2", REALM_TYPES.poe2, {
          firstDay: "2026-11-28",
          days: 8,
        }),
      },
      stash: { [league.name]: stash },
    },
  };
  await expect(
    syncExchangeThenStash({
      realm: "poe2",
      scenario,
      at: `${lastDay}T12:00:00Z`,
      interruptions: [
        {
          matches: (url) =>
            url.pathname.endsWith("/stash/current/item/history"),
          status: 403,
          times: Number.POSITIVE_INFINITY,
        },
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const clock = fakeClock(Date.parse(`${lastDay}T18:00:00Z`));
  const { fetch } = fakePoeNinjaFetch({ scenario, clock });
  await runStashSync({ realm: "poe2", fetch, clock });

  const stored = await storedStashHistory(league);
  expect(stored.sort(byHistoryKey)).toEqual(
    servedStashHistory(stash, { pair: "divine", countedFrom: lastDay }).sort(
      byHistoryKey,
    ),
  );
});

test.each([{ status: 429 }, { status: 503 }])(
  "a run whose Stash history request poe.ninja turns away with $status and a Retry-After longer than the client waits rejects, and sends poe.ninja no request after it",
  async ({ status }) => {
    const league = "Covens";
    const turnedAway: Interruption = {
      ...cutStashHistoryRequest({
        league,
        type: "UniqueMap",
        itemId: "16002",
      }),
      status,
      headers: { "retry-after": "3600" },
      times: Number.POSITIVE_INFINITY,
    };
    const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
    const { fetch, requests } = fakePoeNinjaFetch({
      scenario: {
        poe1: {
          indexState: {
            economyLeagues: [indexStateLeague("poe1", league)],
            oldEconomyLeagues: [],
            buildLeagues: [],
          },
          economies: {
            [league]: leagueEconomy("poe1", REALM_TYPES.poe1, {
              firstDay: "2026-12-03",
              days: 3,
            }),
          },
          stash: { [league]: leagueStashEconomy("poe1", STASH_TYPES.poe1) },
        },
      },
      clock,
      interruptions: [turnedAway],
    });
    await runExchangeSync({ realm: "poe1", fetch, clock });

    await expect(runStashSync({ realm: "poe1", fetch, clock })).rejects.toThrow(
      PoeNinjaError,
    );

    const received = requests.map(({ url }) => new URL(url));
    const firstTurnedAway = received.findIndex(turnedAway.matches);
    expect(firstTurnedAway).toBeGreaterThan(-1);
    const sentAfterIt = received
      .slice(firstTurnedAway + 1)
      .map(
        ({ pathname, searchParams }) =>
          `${pathname} ${searchParams.get("type")} ${searchParams.get("id")}`,
      );
    expect(sentAfterIt).toEqual([]);
  },
);
