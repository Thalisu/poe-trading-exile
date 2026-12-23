import type { LeagueName } from "@/lib/economy/types";
import { syncRealms } from "@/lib/sync/sync-realms";
import { syncStash } from "@/lib/sync/sync-stash";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import type { PoeNinjaScenario, Realm } from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import { localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

export type SyncedLeagues = {
  readonly store: ReturnType<typeof connectStore>;
  readonly reader: ReturnType<typeof connectReader>;
  readonly leagues: readonly LeagueName[];
};

/** Syncs `scenario` for `realm` into the local store, its Stash items too when the scenario gives the realm a `stash`, then hands `run` a store, a reader and the stored name of each League in `leagues` (in that order), closing both connections afterwards; throws when one of those Leagues was not stored. */
export async function withSyncedLeagues<Result>(
  {
    realm,
    scenario,
    leagues,
  }: { realm: Realm; scenario: PoeNinjaScenario; leagues: readonly string[] },
  run: (synced: SyncedLeagues) => Promise<Result>,
): Promise<Result> {
  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const { fetch } = fakePoeNinjaFetch({ scenario, clock });
    await syncRealms({ realms: [realm], fetch, clock, store });
    if (scenario[realm]?.stash !== undefined) {
      const stashStore = connectStashStore({
        databaseUrl: localSupabaseDatabaseUrl,
      });
      try {
        await syncStash({ realms: [realm], fetch, clock, store: stashStore });
      } finally {
        await stashStore.close();
      }
    }
    const stored = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const names = leagues.map((name) => {
      const found = stored.find((league) => league === name);
      if (found === undefined) throw new Error(`expected ${name} to be stored`);
      return found;
    });
    return await run({ store, reader, leagues: names });
  } finally {
    await reader.close();
    await store.close();
  }
}
