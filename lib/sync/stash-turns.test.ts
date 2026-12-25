// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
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
  type ServedRequest,
  cutOff,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedStashHistory } from "@/test/helpers/stash-history";
import {
  runExchangeSync,
  runStashSyncOver,
  runStashSync,
  syncExchangeThenStash,
} from "@/test/helpers/sync-runs";
import { servedLeagues } from "@/test/factories/stash-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a League that has never finished a Stash pass gets its pass before a League that has finished one starts another, and current Leagues get theirs before ended ones", async () => {
  await syncExchangeThenStash({
    realm: "poe1",
    scenario: { poe1: servedLeagues("poe1", { current: ["Keepers"] }) },
    at: "2026-12-01T12:00:00Z",
  });
  await syncExchangeThenStash({
    realm: "poe1",
    scenario: {
      poe1: servedLeagues("poe1", { current: ["Covens", "Keepers"] }),
    },
    at: "2026-12-02T12:00:00Z",
  });
  const poe2 = servedLeagues("poe2", { current: ["Runes of Aldur"] });
  await expect(
    syncExchangeThenStash({
      realm: "poe2",
      scenario: { poe2 },
      at: "2026-12-02T18:00:00Z",
      interruptions: [
        cutStashHistoryRequest({
          league: "Runes of Aldur",
          type: STASH_TYPES.poe2[0],
          itemId: "1001",
        }),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const clock = fakeClock(Date.parse("2026-12-05T12:00:00Z"));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario: {
      poe1: servedLeagues("poe1", {
        current: ["Covens", "Keepers", "Settlers"],
        ended: ["Affliction"],
      }),
      poe2,
    },
    clock,
  });
  await runExchangeSync({ realm: "poe1", fetch, clock });
  await runExchangeSync({ realm: "poe2", fetch, clock });
  const requestsBeforeStash = requests.length;
  await runStashSyncOver({ realms: ["poe1", "poe2"], fetch, clock });

  const leaguesByFirstRequest = new Set(
    requests
      .slice(requestsBeforeStash)
      .map(({ url }) => new URL(url).searchParams.get("league")),
  );
  expect([...leaguesByFirstRequest]).toEqual([
    "Runes of Aldur",
    "Settlers",
    "Keepers",
    "Covens",
    "Affliction",
  ]);
}, 60_000);

test("a League resuming a later Stash pass takes its turn after a League that never finished one", async () => {
  await syncExchangeThenStash({
    realm: "poe1",
    scenario: { poe1: servedLeagues("poe1", { current: ["Covens"] }) },
    at: "2026-12-01T12:00:00Z",
  });
  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: { poe1: servedLeagues("poe1", { current: ["Covens"] }) },
      at: "2026-12-03T12:00:00Z",
      interruptions: [
        cutOff(
          cutStashHistoryRequest({
            league: "Covens",
            type: "UniqueMap",
            itemId: "16002",
          }),
        ),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const clock = fakeClock(Date.parse("2026-12-03T13:00:00Z"));
  const { fetch, requests } = fakePoeNinjaFetch({
    scenario: {
      poe1: servedLeagues("poe1", { current: ["Covens", "Settlers"] }),
    },
    clock,
  });
  await runExchangeSync({ realm: "poe1", fetch, clock });
  const requestsBeforeStash = requests.length;
  await runStashSync({ realm: "poe1", fetch, clock });

  const leaguesByFirstRequest = new Set(
    requests
      .slice(requestsBeforeStash)
      .map(({ url }) => new URL(url).searchParams.get("league")),
  );
  expect([...leaguesByFirstRequest]).toEqual(["Settlers", "Covens"]);
}, 60_000);

test("an ended League whose Stash pass is complete is never requested again, while one whose pass was still running when the League ended finishes it", async () => {
  const finished = { realm: "poe1", name: "Affliction" } as const;
  const cut = { realm: "poe1", name: "Mirage" } as const;
  const lastDay = "2026-12-05";
  const finishedStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, {
    rate: 10,
  });
  const finishedStashServedLater = leagueStashEconomy(
    "poe1",
    STASH_TYPES.poe1,
    { rate: 7 },
  );
  const cutStash = leagueStashEconomy("poe1", STASH_TYPES.poe1, { rate: 20 });

  const served = (
    standing: "current" | "ended",
    stashOfFinished: Record<string, StashTypeEconomy>,
  ): PoeNinjaScenario => {
    const listed = [finished, cut].map(({ name }) =>
      indexStateLeague("poe1", name),
    );
    const economy = leagueEconomy("poe1", REALM_TYPES.poe1, {
      firstDay: "2026-12-03",
      days: 3,
    });
    return {
      poe1: {
        indexState: {
          economyLeagues: standing === "current" ? listed : [],
          oldEconomyLeagues: standing === "ended" ? listed : [],
          buildLeagues: [],
        },
        economies: { [finished.name]: economy, [cut.name]: economy },
        stash: { [finished.name]: stashOfFinished, [cut.name]: cutStash },
      },
    };
  };
  const stashRequests = (requests: readonly ServedRequest[]) =>
    requests
      .map(({ url }) => new URL(url))
      .filter(({ pathname }) => pathname.includes("/stash/"))
      .map(
        ({ pathname, searchParams }) =>
          `${pathname} ${searchParams.get("league")} ${searchParams.get("type")} ${searchParams.get("id")}`,
      )
      .sort();

  await expect(
    syncExchangeThenStash({
      realm: "poe1",
      scenario: served("current", finishedStash),
      at: `${lastDay}T12:00:00Z`,
      interruptions: [
        cutOff(
          cutStashHistoryRequest({
            league: cut.name,
            type: "UniqueMap",
            itemId: "16002",
          }),
        ),
      ],
    }),
  ).rejects.toThrow(PoeNinjaError);

  const finishedHistory = servedStashHistory(finishedStash, {
    pair: "chaos",
    countedFrom: lastDay,
  }).sort(byHistoryKey);
  expect((await storedStashHistory(finished)).sort(byHistoryKey)).toEqual(
    finishedHistory,
  );
  const storedByCutRun = new Set(
    (await storedStashHistory(cut)).map(
      ({ type, itemId }) => `${type} ${itemId}`,
    ),
  );
  const leftByCutRun = Object.entries(cutStash)
    .flatMap(([type, { histories }]) =>
      Object.keys(histories ?? {}).map((itemId) => `${type} ${itemId}`),
    )
    .filter((item) => !storedByCutRun.has(item));
  expect([...storedByCutRun]).toContain("UniqueMap 16001");
  expect(leftByCutRun).toEqual(
    expect.arrayContaining(["UniqueMap 16002", "UniqueWeapon 1001"]),
  );

  const laterRun = await syncExchangeThenStash({
    realm: "poe1",
    scenario: served("ended", finishedStashServedLater),
    at: "2026-12-09T12:00:00Z",
  });

  expect(stashRequests(laterRun)).toEqual(
    leftByCutRun
      .map(
        (item) =>
          `/poe1/api/economy/stash/current/item/history ${cut.name} ${item}`,
      )
      .sort(),
  );
  expect((await storedStashHistory(finished)).sort(byHistoryKey)).toEqual(
    finishedHistory,
  );
  expect((await storedStashHistory(cut)).sort(byHistoryKey)).toEqual(
    servedStashHistory(cutStash, {
      pair: "chaos",
      countedFrom: lastDay,
    }).sort(byHistoryKey),
  );

  const lastRun = await syncExchangeThenStash({
    realm: "poe1",
    scenario: served("ended", finishedStashServedLater),
    at: "2026-12-13T12:00:00Z",
  });

  expect(stashRequests(lastRun)).toEqual([]);
}, 60_000);

test("an ended League with no Exchange history stored gets no stash request in a run, while the other Leagues get theirs", async () => {
  const undated = "Affliction";
  const poe1 = servedLeagues("poe1", {
    current: ["Covens"],
    ended: [undated, "Mirage"],
  });
  const withoutHistories = Object.fromEntries(
    Object.entries(poe1.economies[undated]).map(([type, { overview }]) => [
      type,
      { overview, details: {} },
    ]),
  );

  const requests = await syncExchangeThenStash({
    realm: "poe1",
    scenario: {
      poe1: {
        ...poe1,
        economies: { ...poe1.economies, [undated]: withoutHistories },
      },
    },
    at: "2026-12-05T12:00:00Z",
  });

  const store = connectStashStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const states = await store.stashStates({ realms: ["poe1"] });
    expect(
      states.map(({ league: { name }, standing, lastDay }) => ({
        name,
        standing,
        lastDay,
      })),
    ).toEqual([
      { name: undated, standing: "ended", lastDay: null },
      { name: "Covens", standing: "current", lastDay: "2026-12-05" },
      { name: "Mirage", standing: "ended", lastDay: "2026-12-05" },
    ]);
  } finally {
    await store.close();
  }

  const leaguesAskedForStash = new Set(
    requests
      .map(({ url }) => new URL(url))
      .filter(({ pathname }) => pathname.includes("/stash/"))
      .map(({ searchParams }) => searchParams.get("league")),
  );
  expect([...leaguesAskedForStash]).toEqual(["Covens", "Mirage"]);
}, 60_000);
