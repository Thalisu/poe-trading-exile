// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { REFRESH_INTERVAL_MS, syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { byHistoryKey, servedHistory } from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  detailsItemId,
  detailsUrls,
  fakePoeNinjaFetch,
  missingDetails,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedHistory } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("an item whose details poe.ninja answers 404 is skipped: the run completes and stores every other item of that league and of the next league", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const economy = leagueEconomy(realm, types);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Covens"),
          indexStateLeague(realm, "Hardcore Covens"),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: economy, "Hardcore Covens": economy },
    },
  };
  const missingType = types[2];
  const missingDetailsId = economy[missingType].overview.items[1].detailsId;
  const missingItemId = economy[missingType].details[missingDetailsId].item.id;
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [
      missingDetails({
        league: "Covens",
        type: missingType,
        detailsId: missingDetailsId,
        times: Number.MAX_SAFE_INTEGER,
      }),
    ],
  });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await expect(
      syncRealms({ realms: [realm], fetch: poeNinja.fetch, clock, store }),
    ).resolves.not.toThrow();
  } finally {
    await store.close();
  }

  const served = servedHistory(economy, types);
  const storedCovens = await storedHistory({ realm, name: "Covens" });
  expect([...storedCovens].sort(byHistoryKey)).toEqual(
    served.filter(({ itemId }) => itemId !== missingItemId).sort(byHistoryKey),
  );
  const storedHardcoreCovens = await storedHistory({
    realm,
    name: "Hardcore Covens",
  });
  expect([...storedHardcoreCovens].sort(byHistoryKey)).toEqual(
    [...served].sort(byHistoryKey),
  );
});

test("an item skipped on a 404 is requested again once the league's next pass begins, and that run stores its history when poe.ninja now answers it", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const economy = leagueEconomy(realm, types);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: economy },
    },
  };
  const missingType = types[2];
  const missingDetailsId = economy[missingType].overview.items[1].detailsId;
  const missingItemId = economy[missingType].details[missingDetailsId].item.id;

  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [
      missingDetails({
        league: "Covens",
        type: missingType,
        detailsId: missingDetailsId,
      }),
    ],
  });
  const syncOnce = async () => {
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
  };
  const requestedItemIds = (requests: readonly { url: string }[]) =>
    detailsUrls(requests).map((url) => detailsItemId(economy, url));

  await syncOnce();
  const firstRunRequests = poeNinja.requests.length;
  expect(
    requestedItemIds(poeNinja.requests).filter((id) => id === missingItemId),
  ).toHaveLength(1);

  await clock.sleep(REFRESH_INTERVAL_MS);
  await syncOnce();

  expect(requestedItemIds(poeNinja.requests.slice(firstRunRequests))).toContain(
    missingItemId,
  );
  const storedCovens = await storedHistory({ realm, name: "Covens" });
  expect([...storedCovens].sort(byHistoryKey)).toEqual(
    servedHistory(economy, types).sort(byHistoryKey),
  );
});
