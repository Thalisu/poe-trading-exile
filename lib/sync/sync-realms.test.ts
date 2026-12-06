// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import {
  currencyEconomy,
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
  typeEconomy,
} from "@/test/factories/poe-ninja";
import { byHistoryKey, servedHistory } from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedLeagues } from "@/test/helpers/stored-leagues";
import { storedHistory, storedItemIds } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

function economiesFor(realm: Realm, names: string[]) {
  return Object.fromEntries(
    names.map((name) => [name, leagueEconomy(realm, REALM_TYPES[realm])]),
  );
}

test("stores each realm's economy and old economy leagues, hardcore challenge leagues included, without Standard, Hardcore or private leagues", async () => {
  const poe1Private = "Covens Gauntlet (PL51234)";
  const poe2Private = "Rune Rush (PL60001)";
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [
          indexStateLeague("poe1", "Covens"),
          indexStateLeague("poe1", "Hardcore Covens"),
          indexStateLeague("poe1", "Standard"),
          indexStateLeague("poe1", "Hardcore"),
          indexStateLeague("poe1", poe1Private, { isPrivate: true }),
        ],
        oldEconomyLeagues: [
          indexStateLeague("poe1", "Mirage"),
          indexStateLeague("poe1", "Hardcore Mirage"),
        ],
        buildLeagues: [indexStateLeague("poe1", "Covens")],
      },
      economies: economiesFor("poe1", [
        "Covens",
        "Hardcore Covens",
        "Standard",
        "Hardcore",
        poe1Private,
        "Mirage",
        "Hardcore Mirage",
      ]),
    },
    poe2: {
      indexState: {
        economyLeagues: [
          indexStateLeague("poe2", "Runes of Aldur"),
          indexStateLeague("poe2", "HC Runes of Aldur", { hardcore: true }),
          indexStateLeague("poe2", "Standard"),
          indexStateLeague("poe2", "Hardcore", { hardcore: true }),
          indexStateLeague("poe2", poe2Private, { isPrivate: true }),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
      },
      economies: economiesFor("poe2", [
        "Runes of Aldur",
        "HC Runes of Aldur",
        "Standard",
        "Hardcore",
        poe2Private,
      ]),
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({
      realms: ["poe1", "poe2"],
      fetch: poeNinja.fetch,
      clock,
      store,
    });
  } finally {
    await store.close();
  }

  const stored = await storedLeagues(["poe1", "poe2"]);
  expect(stored.map(({ realm, name }) => `${realm}/${name}`).sort()).toEqual(
    [
      "poe1/Covens",
      "poe1/Hardcore Covens",
      "poe1/Hardcore Mirage",
      "poe1/Mirage",
      "poe2/HC Runes of Aldur",
      "poe2/Runes of Aldur",
    ].sort(),
  );
});

test("stores on each league its Day 0 as the first day of its Core pair history, whatever day its other items start", async () => {
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy("poe1", REALM_TYPES.poe1, {
          firstDay: "2026-11-20",
          firstDayByItem: { alch: "2026-11-23" },
        }),
      },
    },
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        "Runes of Aldur": leagueEconomy("poe2", REALM_TYPES.poe2, {
          firstDay: "2026-11-14",
          firstDayByItem: { exalted: "2026-11-10", alch: "2026-11-17" },
        }),
      },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({
      realms: ["poe1", "poe2"],
      fetch: poeNinja.fetch,
      clock,
      store,
    });
  } finally {
    await store.close();
  }

  const stored = await storedLeagues(["poe1", "poe2"]);
  expect(
    stored.map(({ realm, name, dayZero, corePair }) => ({
      realm,
      name,
      dayZero,
      corePair,
    })),
  ).toEqual([
    {
      realm: "poe1",
      name: "Covens",
      dayZero: "2026-11-20",
      corePair: { primary: "chaos", secondary: "divine" },
    },
    {
      realm: "poe2",
      name: "Runes of Aldur",
      dayZero: "2026-11-14",
      corePair: { primary: "divine", secondary: "chaos" },
    },
  ]);
});

test("a PoE 2 league poe.ninja stops listing stays stored with its Day 0 and every history row, and now reads as ended", async () => {
  const realm: Realm = "poe2";
  const types = REALM_TYPES[realm];
  const league = "Runes of Aldur";
  const economy = leagueEconomy(realm, types, { firstDay: "2026-11-14" });
  const runs: PoeNinjaScenario[] = [
    {
      [realm]: {
        indexState: {
          economyLeagues: [
            indexStateLeague(realm, league),
            indexStateLeague(realm, "Standard"),
          ],
          oldEconomyLeagues: [],
          buildLeagues: [indexStateLeague(realm, league)],
        },
        economies: { [league]: economy, Standard: leagueEconomy(realm, types) },
      },
    },
    {
      [realm]: {
        indexState: {
          economyLeagues: [indexStateLeague(realm, "Standard")],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: { Standard: leagueEconomy(realm, types) },
      },
    },
  ];

  for (const scenario of runs) {
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({ scenario, clock });
    const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      await syncRealms({
        realms: [realm],
        fetch: poeNinja.fetch,
        clock,
        store,
      });
    } finally {
      await store.close();
    }
  }

  const leagues = await storedLeagues([realm]);
  expect(
    leagues.map(({ name, dayZero, standing }) => ({ name, dayZero, standing })),
  ).toEqual([{ name: league, dayZero: "2026-11-14", standing: "ended" }]);
  const stored = await storedHistory({ realm, name: league });
  const expected = servedHistory(economy, types);
  expect(expected.length).toBeGreaterThan(0);
  expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
});

test("a Currency overview that also lists the core currencies among its lines syncs, storing each core currency once with its history", async () => {
  const leagues = { poe1: "Covens", poe2: "Runes of Aldur" } as const;
  const coreIds = {
    poe1: ["chaos", "divine"],
    poe2: ["chaos", "divine", "exalted"],
  };
  const economyOf = (realm: Realm) => ({
    ...leagueEconomy(realm, REALM_TYPES[realm]),
    ...currencyEconomy(realm, { coreItemsAsLines: true }),
  });
  const economies = { poe1: economyOf("poe1"), poe2: economyOf("poe2") };
  const scenario: PoeNinjaScenario = Object.fromEntries(
    (["poe1", "poe2"] as const).map((realm) => [
      realm,
      {
        indexState: {
          economyLeagues: [indexStateLeague(realm, leagues[realm])],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: { [leagues[realm]]: economies[realm] },
      },
    ]),
  );
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({
      realms: ["poe1", "poe2"],
      fetch: poeNinja.fetch,
      clock,
      store,
    });
  } finally {
    await store.close();
  }

  for (const realm of ["poe1", "poe2"] as const) {
    const itemIds = await storedItemIds(realm);
    expect(itemIds.filter((id) => coreIds[realm].includes(id)).sort()).toEqual(
      coreIds[realm],
    );
    const stored = await storedHistory({ realm, name: leagues[realm] });
    const expected = servedHistory(economies[realm], REALM_TYPES[realm]);
    expect(
      expected.filter(({ itemId }) => coreIds[realm].includes(itemId)).length,
    ).toBeGreaterThan(0);
    expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
  }
});

test("an overview listing items without an image syncs, storing those items with their history and no image while the others keep theirs", async () => {
  const cases = {
    poe1: {
      league: "Covens",
      type: "DivinationCard",
      withoutImage: ["divinationcard-first", "divinationcard-second"],
    },
    poe2: {
      league: "Runes of Aldur",
      type: "Fragments",
      withoutImage: ["fragments-first"],
    },
  } as const;
  const economyOf = (realm: Realm) => ({
    ...leagueEconomy(realm, REALM_TYPES[realm]),
    ...typeEconomy(realm, cases[realm].type, {
      withoutImage: cases[realm].withoutImage,
    }),
  });
  const economies = { poe1: economyOf("poe1"), poe2: economyOf("poe2") };
  const scenario: PoeNinjaScenario = Object.fromEntries(
    (["poe1", "poe2"] as const).map((realm) => [
      realm,
      {
        indexState: {
          economyLeagues: [indexStateLeague(realm, cases[realm].league)],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: { [cases[realm].league]: economies[realm] },
      },
    ]),
  );
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({
      realms: ["poe1", "poe2"],
      fetch: poeNinja.fetch,
      clock,
      store,
    });

    for (const realm of ["poe1", "poe2"] as const) {
      const { type, league } = cases[realm];
      const served = economies[realm][type].overview.items;
      const [state] = await store.leagueStates({ realm });
      if (state?.start.kind !== "known")
        throw new Error(
          "expected the synced League to have its Core pair and Day 0",
        );
      const inputs = await store.rankingInputs({
        league: state.league,
        type,
        throughDay: leagueDay(2),
        base: state.start.corePair.primary,
      });
      const items = inputs.kind === "read" ? inputs.items : [];
      expect(items.map(({ itemId, image }) => ({ itemId, image }))).toEqual(
        served.map(({ id, image }) => ({ itemId: id, image: image ?? null })),
      );
      expect(served.some(({ image }) => image === undefined)).toBe(true);

      const stored = await storedHistory({ realm, name: league });
      const expected = servedHistory(economies[realm], REALM_TYPES[realm]);
      expect([...stored].sort(byHistoryKey)).toEqual(
        expected.sort(byHistoryKey),
      );
    }
  } finally {
    await store.close();
  }
});
