// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import {
  syncStatusAnswerSchema,
  syncStatusPath,
  type DataVersion,
} from "@/lib/sync-status/contract";
import {
  readSyncStatus,
  respondSyncStatus,
} from "@/lib/sync-status/sync-status";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import {
  stashHistorySchema,
  stashOverviewSchema,
} from "@/lib/poe-ninja/stash-schemas";
import { syncRealms } from "@/lib/sync/sync-realms";
import { syncStash } from "@/lib/sync/sync-stash";
import { STASH_REFRESH_INTERVAL_MS } from "@/lib/sync/stash-turns";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { leagueStashEconomy, stashOverview } from "@/test/factories/stash";
import { pricedDay } from "@/test/factories/priced-day";
import { dawnScenario } from "@/test/factories/stash-leagues";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutStashHistoryRequest,
  fakePoeNinjaFetch,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stash-history";
import { pollSyncStatus } from "@/test/helpers/poll-sync-status";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a poll during a league's first Stash pass answers its Stash items synced out of a total counting every stash type, the types not reached yet included, and a league with no pass begun as unread", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const firstType = "ClusterJewel";
  const laterType = "Map";
  const listed = leagueStashEconomy(realm, [firstType, laterType], {
    extraItemsByType: { [laterType]: [{ id: 9001, name: "Fourth Map" }] },
  });
  const covensStash = {
    ...Object.fromEntries(
      STASH_TYPES[realm].map((type) => [
        type,
        { overview: stashOverview(realm, []) },
      ]),
    ),
    ...listed,
  };
  const firstTypeItems = listed[firstType].overview.lines;
  const laterTypeItems = listed[laterType].overview.lines;
  const itemsBeforeCut = 2;
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [indexStateLeague(realm, "Mirage")],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy(realm, types),
        Mirage: leagueEconomy(realm, types),
      },
      stash: { Covens: covensStash },
    },
  };

  const clock = fakeClock();
  const unreadItems = [
    ...firstTypeItems
      .slice(itemsBeforeCut)
      .map(({ id }) => ({ type: firstType, itemId: String(id) })),
    ...laterTypeItems.map(({ id }) => ({
      type: laterType,
      itemId: String(id),
    })),
  ];
  const { fetch } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: unreadItems.map((unread) =>
      cutStashHistoryRequest({ league: "Covens", ...unread }),
    ),
  });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const stashStore = connectStashStore({
    databaseUrl: localSupabaseDatabaseUrl,
  });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({ realms: [realm], fetch, clock, store });
    await expect(
      syncStash({ realms: [realm], fetch, clock, store: stashStore }),
    ).rejects.toThrow(PoeNinjaError);

    const { version: shown } = await readSyncStatus({
      reader,
      clock,
      realm,
      market: "exchange",
    });
    const response = await respondSyncStatus({
      request: new Request(
        new URL(
          syncStatusPath({ realm, market: "exchange", shown }),
          "http://localhost",
        ),
      ),
      reader,
      clock,
    });

    expect(response.status).toBe(200);
    const answer = syncStatusAnswerSchema.parse(await response.json());
    if (answer.leagues.kind !== "some")
      throw new Error(`expected leagues, got ${answer.leagues.kind}`);
    const stashAnswered = Object.fromEntries(
      answer.leagues.leagues.map((entry) => [entry.league, entry.stash]),
    );
    expect(stashAnswered).toEqual({
      Covens: {
        kind: "filling",
        done: itemsBeforeCut,
        total: firstTypeItems.length + laterTypeItems.length,
      },
      Mirage: { kind: "unread" },
    });
  } finally {
    await reader.close();
    await stashStore.close();
    await store.close();
  }
});

test("a poll answers a league that finished a full Stash pass as synced with the time on the clock since that pass ended, and still does while its next pass runs", async () => {
  const realm: Realm = "poe1";
  const listedType = "ClusterJewel";
  const listed = leagueStashEconomy(realm, [listedType]);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: leagueEconomy(realm, REALM_TYPES[realm]) },
      stash: {
        Covens: {
          ...Object.fromEntries(
            STASH_TYPES[realm].map((type) => [
              type,
              { overview: stashOverview(realm, []) },
            ]),
          ),
          ...listed,
        },
      },
    },
  };

  const clock = fakeClock();
  const { fetch } = fakePoeNinjaFetch({ scenario, clock });
  const { fetch: fetchCutMidPass } = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [
      cutStashHistoryRequest({
        league: "Covens",
        type: listedType,
        itemId: String(listed[listedType].overview.lines[1].id),
      }),
    ],
  });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const stashStore = connectStashStore({
    databaseUrl: localSupabaseDatabaseUrl,
  });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  const pollStash = async () => {
    const { version: shown } = await readSyncStatus({
      reader,
      clock,
      realm,
      market: "exchange",
    });
    const answer = await pollSyncStatus({ reader, clock, realm, shown });
    if (answer.leagues.kind !== "some")
      throw new Error(`expected leagues, got ${answer.leagues.kind}`);
    return Object.fromEntries(
      answer.leagues.leagues.map((entry) => [entry.league, entry.stash]),
    );
  };
  try {
    await syncRealms({ realms: [realm], fetch, clock, store });
    const firstPassStartedAt = clock.now();
    await syncStash({ realms: [realm], fetch, clock, store: stashStore });
    const firstPassEndedAt = clock.now();
    expect(firstPassEndedAt).toBeGreaterThan(firstPassStartedAt);

    await clock.sleep(5 * 60 * 60_000);
    expect(await pollStash()).toEqual({
      Covens: { kind: "synced", ms: clock.now() - firstPassEndedAt },
    });

    await clock.sleep(STASH_REFRESH_INTERVAL_MS);
    await expect(
      syncStash({
        realms: [realm],
        fetch: fetchCutMidPass,
        clock,
        store: stashStore,
      }),
    ).rejects.toThrow(PoeNinjaError);

    expect(await pollStash()).toEqual({
      Covens: { kind: "synced", ms: clock.now() - firstPassEndedAt },
    });
  } finally {
    await reader.close();
    await stashStore.close();
    await store.close();
  }
});

test("Stash items synced into a league leave its Exchange item count, its data age, its newer-data answer and its last League day as they were", async () => {
  const realm: Realm = "poe1";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy(realm, REALM_TYPES[realm], {
          firstDay: "2026-12-01",
          days: 3,
        }),
      },
      stash: { Covens: leagueStashEconomy(realm, STASH_TYPES[realm]) },
    },
  };

  const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
  const { fetch } = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const stashStore = connectStashStore({
    databaseUrl: localSupabaseDatabaseUrl,
  });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  const readCovens = async (shown: DataVersion) => {
    const { leagues, newerData } = await pollSyncStatus({
      reader,
      clock,
      realm,
      shown,
    });
    if (leagues.kind !== "some")
      throw new Error(`expected leagues, got ${leagues.kind}`);
    const [{ items, age, stash }] = leagues.leagues;
    if (age.kind !== "aged") throw new Error("expected Covens to have an age");
    const [{ lastLeagueDay }] = await reader.leagueReports({ realm });
    return {
      exchange: {
        items,
        dataChangedAt: clock.now() - age.ms,
        newerData,
        lastLeagueDay,
      },
      stash,
    };
  };
  try {
    await syncRealms({ realms: [realm], fetch, clock, store });
    const { version: shown } = await readSyncStatus({
      reader,
      clock,
      realm,
      market: "exchange",
    });
    const before = await readCovens(shown);
    expect(before.exchange).toMatchObject({
      items: { kind: "synced" },
      newerData: { kind: "none" },
      lastLeagueDay: 2,
    });
    expect(before.stash).toEqual({ kind: "unread" });

    await clock.sleep(60 * 60_000);
    await syncStash({ realms: [realm], fetch, clock, store: stashStore });

    const stashDays = (await storedStashHistory({ realm, name: "Covens" })).map(
      ({ day }) => day,
    );
    expect(stashDays).toContain("2026-12-05");
    const after = await readCovens(shown);
    expect(after.stash).toMatchObject({ kind: "synced" });
    expect(after.exchange).toEqual(before.exchange);
  } finally {
    await reader.close();
    await stashStore.close();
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
