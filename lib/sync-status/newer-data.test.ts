// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { type DataVersion } from "@/lib/sync-status/contract";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { REALM_TYPES } from "@/lib/economy/realms";
import { REFRESH_INTERVAL_MS, syncRealms } from "@/lib/sync/sync-realms";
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
import { pollSyncStatus } from "@/test/helpers/poll-sync-status";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import {
  stashHistorySchema,
  stashOverviewSchema,
} from "@/lib/poe-ninja/stash-schemas";
import { connectStashStore } from "@/lib/store/stash-store";
import { stashOverview } from "@/test/factories/stash";
import { pricedDay } from "@/test/factories/priced-day";
import { dawnScenario } from "@/test/factories/stash-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a poll answers newer data available when the store's data changed since the version the page shows, and none when it did not, a refresh answered entirely 304 included", async () => {
  const realm: Realm = "poe2";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Dawn: leagueEconomy(realm, REALM_TYPES[realm]) },
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  const poll = (shown: DataVersion) =>
    pollSyncStatus({ reader, clock, realm, shown });
  try {
    const { version: shownBeforeSync } = await readSyncStatus({
      reader,
      clock,
      realm,
      market: "exchange",
    });
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock, etags: true }).fetch,
      clock,
      store,
    });

    expect(await poll(shownBeforeSync)).toMatchObject({
      newerData: { kind: "available" },
    });

    const { version: shownAfterSync } = await readSyncStatus({
      reader,
      clock,
      realm,
      market: "exchange",
    });
    expect(await poll(shownAfterSync)).toMatchObject({
      newerData: { kind: "none" },
    });

    await clock.sleep(REFRESH_INTERVAL_MS);
    const refresh = fakePoeNinjaFetch({ scenario, clock, etags: true });
    await syncRealms({ realms: [realm], fetch: refresh.fetch, clock, store });
    expect(refresh.requests.length).toBeGreaterThan(0);

    expect(await poll(shownAfterSync)).toMatchObject({
      newerData: { kind: "none" },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("a Stash page's poll answers newer data available once the running Stash pass stores an item's history and again once that pass ends, while an Exchange page's poll keeps answering none", async () => {
  const realm: Realm = "poe1";
  const type = "UniqueWeapon";
  const scenario = dawnScenario({
    divineInChaos: [200, 201, 202, 203, 204],
    items: [],
  });
  const overview = stashOverviewSchema({ realm }).parse(
    stashOverview(realm, [{ id: 1001, name: "Listed Bow" }]),
  );
  const [{ itemId }] = overview.items;
  const history = stashHistorySchema({
    countedFrom: pricedDay("2026-12-05"),
  }).parse([
    { count: 20, value: 800, daysAgo: 1 },
    { count: 21, value: 820, daysAgo: 0 },
  ]);

  const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
  const { fetch } = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const stashStore = connectStashStore({
    databaseUrl: localSupabaseDatabaseUrl,
  });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  const openPage = async (market: "exchange" | "stash") => {
    const { version } = await readSyncStatus({ reader, clock, realm, market });
    return version;
  };
  const newerDataFor = async (
    market: "exchange" | "stash",
    shown: DataVersion,
  ) => {
    const { newerData } = await pollSyncStatus({
      reader,
      clock,
      realm,
      market,
      shown,
    });
    return newerData;
  };
  try {
    await syncRealms({ realms: [realm], fetch, clock, store });
    const [{ league }] = await store.leagueStates({ realm });
    await clock.sleep(60_000);
    await stashStore.beginStashPass({
      league,
      listings: [
        { type, answer: { kind: "fresh", value: overview, etag: null } },
      ],
      at: new Date(clock.now()),
    });
    const exchangeShown = await openPage("exchange");
    const stashShownBeforeItem = await openPage("stash");
    expect(await newerDataFor("stash", stashShownBeforeItem)).toEqual({
      kind: "none",
    });

    await clock.sleep(60_000);
    await stashStore.recordStashItem({
      league,
      type,
      itemId,
      answer: {
        kind: "fresh",
        value: history.map((point) => ({
          ...point,
          pair: BASE_CURRENCY_ITEMS.chaos,
        })),
        etag: null,
      },
      at: new Date(clock.now()),
    });
    expect(await newerDataFor("exchange", exchangeShown)).toEqual({
      kind: "none",
    });
    expect(await newerDataFor("stash", stashShownBeforeItem)).toEqual({
      kind: "available",
    });

    const stashShownBeforePassEnd = await openPage("stash");
    expect(await newerDataFor("stash", stashShownBeforePassEnd)).toEqual({
      kind: "none",
    });

    await clock.sleep(60_000);
    await stashStore.completeStashPass({ league, at: new Date(clock.now()) });
    expect(await newerDataFor("exchange", exchangeShown)).toEqual({
      kind: "none",
    });
    expect(await newerDataFor("stash", stashShownBeforePassEnd)).toEqual({
      kind: "available",
    });
  } finally {
    await reader.close();
    await stashStore.close();
    await store.close();
  }
});
