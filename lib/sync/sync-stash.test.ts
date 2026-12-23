// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { syncRealms } from "@/lib/sync/sync-realms";
import { syncStash } from "@/lib/sync/sync-stash";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  leagueStashEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import {
  byHistoryKey,
  servedStashHistory,
} from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test.each<{ realm: Realm; pair: string; current: string; ended: string }>([
  { realm: "poe1", pair: "chaos", current: "Covens", ended: "Mirage" },
  {
    realm: "poe2",
    pair: "divine",
    current: "Runes of Aldur",
    ended: "Rise of the Abyssal",
  },
])(
  "a run stores the history of every Stash item of every type of the $realm stash list, from the first day poe.ninja serves, each day with its rate and its listing count",
  async ({ realm, pair, current, ended }) => {
    const currentStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      days: 16,
      rate: 10,
    });
    const endedStash = leagueStashEconomy(realm, STASH_TYPES[realm], {
      days: 20,
      rate: 7,
    });
    const scenario: PoeNinjaScenario = {
      [realm]: {
        indexState: {
          economyLeagues: [indexStateLeague(realm, current)],
          oldEconomyLeagues: [indexStateLeague(realm, ended)],
          buildLeagues: [],
        },
        economies: {
          [current]: leagueEconomy(realm, REALM_TYPES[realm], {
            firstDay: "2026-11-20",
            days: 16,
          }),
          [ended]: leagueEconomy(realm, REALM_TYPES[realm], {
            firstDay: "2026-06-01",
            days: 20,
          }),
        },
        stash: { [current]: currentStash, [ended]: endedStash },
      },
    };

    const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
    const { fetch } = fakePoeNinjaFetch({ scenario, clock });
    const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      await syncRealms({ realms: [realm], fetch, clock, store });
    } finally {
      await store.close();
    }
    const stashStore = connectStashStore({
      databaseUrl: localSupabaseDatabaseUrl,
    });
    try {
      await syncStash({ realms: [realm], fetch, clock, store: stashStore });
    } finally {
      await stashStore.close();
    }

    const storedCurrent = await storedStashHistory({ realm, name: current });
    const storedEnded = await storedStashHistory({ realm, name: ended });
    expect(storedCurrent.sort(byHistoryKey)).toEqual(
      servedStashHistory(currentStash, {
        pair,
        countedFrom: "2026-12-05",
      }).sort(byHistoryKey),
    );
    expect(storedEnded.sort(byHistoryKey)).toEqual(
      servedStashHistory(endedStash, {
        pair,
        countedFrom: "2026-06-20",
      }).sort(byHistoryKey),
    );
  },
);
