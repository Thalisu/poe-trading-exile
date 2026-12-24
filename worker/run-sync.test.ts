// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { connectStore } from "@/lib/store/league-store";
import { runSync } from "@/worker/run-sync";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { leagueStashEconomy } from "@/test/factories/stash";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

async function backendsNamed(applicationName: string): Promise<number> {
  const [row] = await localDatabase()<{ count: number }[]>`
    select count(*)::int as count from pg_stat_activity where application_name = ${applicationName}
  `;
  return row.count;
}

/** What poe.ninja serves for both Realms on the fake clock's default day: every Exchange and stash type of a current and an ended PoE 1 League and of a current PoE 2 League. */
function bothRealmsScenario(): PoeNinjaScenario {
  const currentDays = { firstDay: "2026-12-03", days: 3 };
  return {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [indexStateLeague("poe1", "Mirage")],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy("poe1", REALM_TYPES.poe1, currentDays),
        Mirage: leagueEconomy("poe1", REALM_TYPES.poe1),
      },
      stash: {
        Covens: leagueStashEconomy("poe1", STASH_TYPES.poe1),
        Mirage: leagueStashEconomy("poe1", STASH_TYPES.poe1),
      },
    },
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        "Runes of Aldur": leagueEconomy("poe2", REALM_TYPES.poe2, currentDays),
      },
      stash: {
        "Runes of Aldur": leagueStashEconomy("poe2", STASH_TYPES.poe2),
      },
    },
  };
}

test("a run started from an environment whose DATABASE_URL points at the store syncs every League of both Realms into it and closes its connection", async () => {
  const scenario = bothRealmsScenario();
  // A name only this run's connections carry, so its backends can be told apart from any other client's.
  const applicationName = `run-sync-test-${process.pid}-${Date.now()}`;
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  let mostBackendsDuringRun = 0;
  const fetch = async (input: URL, init?: RequestInit): Promise<Response> => {
    mostBackendsDuringRun = Math.max(
      mostBackendsDuringRun,
      await backendsNamed(applicationName),
    );
    return poeNinja.fetch(input, init);
  };

  await runSync({
    env: {
      DATABASE_URL: `${localSupabaseDatabaseUrl}?application_name=${applicationName}`,
    },
    fetch,
    clock,
  });

  const reader = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const synced = {
      poe1: await reader.leagueProgress({ realm: "poe1" }),
      poe2: await reader.leagueProgress({ realm: "poe2" }),
    };
    const leagues = [...synced.poe1, ...synced.poe2];
    expect(
      leagues.map(({ league }) => `${league.realm}/${league.name}`).sort(),
    ).toEqual(["poe1/Covens", "poe1/Mirage", "poe2/Runes of Aldur"].sort());
    for (const { items } of leagues) {
      expect(items.found).toBeGreaterThan(0);
      expect(items.synced).toBe(items.found);
    }
  } finally {
    await reader.close();
  }

  expect(mostBackendsDuringRun).toBeGreaterThan(0);
  expect(await backendsNamed(applicationName)).toBe(0);
});

test("in one run, every Exchange request of both Realms reaches poe.ninja before the first stash request", async () => {
  const clock = fakeClock();
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario: bothRealmsScenario(),
    clock,
  });

  await runSync({
    env: { DATABASE_URL: localSupabaseDatabaseUrl },
    fetch,
    clock,
  });

  const economyRequests = requests.flatMap(({ url }) => {
    const [, realm, , section, kind] = new URL(url).pathname.split("/");
    return section === "economy" ? [{ realm, kind }] : [];
  });
  const firstStash = economyRequests.findIndex(({ kind }) => kind === "stash");
  const exchangePhaseEnd =
    firstStash === -1 ? economyRequests.length : firstStash;
  const servedIn = (phase: typeof economyRequests) =>
    [...new Set(phase.map(({ realm, kind }) => `${realm} ${kind}`))].sort();
  expect({
    beforeFirstStash: servedIn(economyRequests.slice(0, exchangePhaseEnd)),
    fromFirstStashOn: servedIn(economyRequests.slice(exchangePhaseEnd)),
  }).toEqual({
    beforeFirstStash: ["poe1 exchange", "poe2 exchange"],
    fromFirstStashOn: ["poe1 stash", "poe2 stash"],
  });
});

test("a run whose sync fails ends with that same failure and leaves no connection to the store open", async () => {
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: leagueEconomy("poe1", REALM_TYPES.poe1) },
    },
  };
  const applicationName = `run-sync-test-${process.pid}-${Date.now()}`;
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const networkFailure = new TypeError("fetch failed");
  let backendsWhenSyncFailed: number | undefined;
  // The index answers so the run reaches the store before poe.ninja drops off the network.
  const fetch = async (input: URL, init?: RequestInit): Promise<Response> => {
    if (input.pathname.endsWith("/index-state"))
      return poeNinja.fetch(input, init);
    backendsWhenSyncFailed ??= await backendsNamed(applicationName);
    throw networkFailure;
  };

  const run = runSync({
    env: {
      DATABASE_URL: `${localSupabaseDatabaseUrl}?application_name=${applicationName}`,
    },
    fetch,
    clock,
  });

  await expect(run).rejects.toBe(networkFailure);
  expect(backendsWhenSyncFailed).toBeGreaterThan(0);
  expect(await backendsNamed(applicationName)).toBe(0);
});

test.each([
  { case: "missing", env: {} },
  { case: "not a URL", env: { DATABASE_URL: "not-a-url" } },
])(
  "a run started with DATABASE_URL $case fails with an error naming DATABASE_URL before any request reaches poe.ninja",
  async ({ env }) => {
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({ scenario: {}, clock });

    await expect(
      runSync({ env, fetch: poeNinja.fetch, clock }),
    ).rejects.toThrow(/DATABASE_URL/);
    expect(poeNinja.requests).toEqual([]);
  },
);
