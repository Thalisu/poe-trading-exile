// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import { readSelection } from "@/lib/ranking/selection";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("reads an address with no selections as PoE 1, Divine, Currency, the current League plus the previous ended one, ranked by the current League, up to League day 3", async () => {
  const realm: Realm = "poe1";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [indexStateLeague(realm, "Mirage")],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy(realm, REALM_TYPES[realm], { days: 4 }),
        Mirage: leagueEconomy(realm, REALM_TYPES[realm], { days: 4 }),
      },
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const states = await store.leagueStates({ realm });
    for (const name of ["Covens", "Mirage"]) {
      const stored = states.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start.kind).toBe("known");
    }

    const { query } = await readSelection({
      reader,
      realm: "poe1",
      params: {},
    });

    expect({
      realm: query.realm,
      base: query.base,
      type: query.type,
      leagues: query.leagues,
      upTo: query.upTo,
    }).toEqual({
      realm: "poe1",
      base: "divine",
      type: "Currency",
      leagues: { kind: "some", rankBy: "Covens", others: ["Mirage"] },
      upTo: 3,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('lists a Realm\'s Leagues in a "Current" group and an "Ended" group, each hardcore challenge League as its own entry', async () => {
  const realm: Realm = "poe1";
  const firstDays: Record<string, string> = {
    Keepers: "2026-11-20",
    "Hardcore Keepers": "2026-11-20",
    Mercenaries: "2026-06-01",
    "Hardcore Mercenaries": "2026-06-01",
    Settlers: "2025-08-01",
    Affliction: "2026-01-10",
  };
  const economies = Object.fromEntries(
    Object.entries(firstDays).map(([name, firstDay]) => [
      name,
      leagueEconomy(realm, REALM_TYPES[realm], { firstDay }),
    ]),
  );
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Hardcore Keepers"),
          indexStateLeague(realm, "Keepers"),
        ],
        oldEconomyLeagues: [
          "Affliction",
          "Hardcore Mercenaries",
          "Settlers",
          "Mercenaries",
        ].map((name) => indexStateLeague(realm, name)),
        buildLeagues: [],
      },
      economies,
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const reports = await store.leagueReports({ realm });
    for (const [name, firstDay] of Object.entries(firstDays)) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }

    const { leagues } = await readSelection({
      reader,
      realm: "poe1",
      params: {},
    });

    expect(leagues).toEqual({
      current: [
        { name: "Keepers", checked: true },
        { name: "Hardcore Keepers", checked: false },
      ],
      ended: [
        { name: "Mercenaries", checked: true },
        { name: "Hardcore Mercenaries", checked: false },
        { name: "Affliction", checked: false },
        { name: "Settlers", checked: false },
      ],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('bounds "Up to day" from League day 1 to the last League day of the longest selected League', async () => {
  const realm: Realm = "poe1";
  const histories: Record<string, { firstDay: string; days: number }> = {
    Covens: { firstDay: "2026-11-20", days: 6 },
    Mirage: { firstDay: "2026-06-01", days: 12 },
    Affliction: { firstDay: "2026-01-10", days: 20 },
  };
  const economies = Object.fromEntries(
    Object.entries(histories).map(([name, history]) => [
      name,
      leagueEconomy(realm, REALM_TYPES[realm], history),
    ]),
  );
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [
          indexStateLeague(realm, "Affliction"),
          indexStateLeague(realm, "Mirage"),
        ],
        buildLeagues: [],
      },
      economies,
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const reports = await store.leagueReports({ realm });
    for (const [name, { firstDay }] of Object.entries(histories)) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }

    const selection = await readSelection({
      reader,
      realm: "poe1",
      params: {},
    });
    expect(selection.query.leagues).toEqual({
      kind: "some",
      rankBy: "Covens",
      others: ["Mirage"],
    });

    expect(selection.upToRange).toEqual({
      first: leagueDay(1),
      last: leagueDay(11),
    });

    const beyond = await readSelection({
      reader,
      realm: "poe1",
      params: { upTo: "40" },
    });

    expect(beyond.query.upTo).toBe(leagueDay(11));
  } finally {
    await reader.close();
    await store.close();
  }
});

test("reads the Realm only from the route, so a realm parameter in the page's query does not change the Realm, its Leagues or its types", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
    const poe2Leagues = [
      "Dawn of the Hunt",
      "HC Runes of Aldur",
      "Rise of the Abyssal",
      "Runes of Aldur",
    ];

    const selection = await readSelection({
      reader,
      realm: "poe2",
      params: { realm: "poe1" },
    });

    const selectedNames =
      selection.query.leagues.kind === "some"
        ? [selection.query.leagues.rankBy, ...selection.query.leagues.others]
        : [];
    expect({
      realm: selection.query.realm,
      types: selection.types,
      choices: [...selection.leagues.current, ...selection.leagues.ended]
        .map(({ name }) => name)
        .sort(),
      selectedOutsideRealm: selectedNames.filter(
        (name) => !poe2Leagues.includes(name),
      ),
    }).toEqual({
      realm: "poe2",
      types: REALM_TYPES.poe2,
      choices: poe2Leagues,
      selectedOutsideRealm: [],
    });
    expect(selectedNames).not.toEqual([]);
  } finally {
    await reader.close();
    await store.close();
  }
});
