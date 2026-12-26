import { syncRealms } from "@/lib/sync/sync-realms";
import { syncStash } from "@/lib/sync/sync-stash";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import { type PoeNinjaScenario, type Realm } from "@/test/factories/poe-ninja";
import { fakeClock, type FakeClock } from "@/test/mocks/clock";
import {
  fakePoeNinjaFetch,
  type FakePoeNinja,
  type Interruption,
  type ServedRequest,
} from "@/test/mocks/poe-ninja";
import { localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

type RunArgs = {
  realm: Realm;
  fetch: FakePoeNinja["fetch"];
  clock: FakeClock;
};

export async function runExchangeSync({ realm, fetch, clock }: RunArgs) {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({ realms: [realm], fetch, clock, store });
  } finally {
    await store.close();
  }
}

export async function runStashSyncOver({
  realms,
  fetch,
  clock,
}: Omit<RunArgs, "realm"> & { realms: readonly Realm[] }) {
  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncStash({ realms, fetch, clock, store });
  } finally {
    await store.close();
  }
}

export async function runStashSync({ realm, fetch, clock }: RunArgs) {
  await runStashSyncOver({ realms: [realm], fetch, clock });
}

/** One run over `realm` at `at`: the Exchange sync, then the Stash sync. Gives back every request poe.ninja received. */
export async function syncExchangeThenStash({
  realm,
  scenario,
  at,
  etags,
  interruptions,
}: {
  realm: Realm;
  scenario: PoeNinjaScenario;
  at: string;
  etags?: boolean;
  interruptions?: readonly Interruption[];
}): Promise<readonly ServedRequest[]> {
  const clock = fakeClock(Date.parse(at));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario,
    clock,
    etags,
    interruptions,
  });
  await runExchangeSync({ realm, fetch, clock });
  await runStashSync({ realm, fetch, clock });
  return requests;
}
