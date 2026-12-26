// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import { selectionHref } from "@/lib/ranking/address";
import { type RankingQuery } from "@/lib/ranking/contract";
import { readRanking } from "@/lib/ranking/ranking";
import { readSelection } from "@/lib/ranking/selection";
import { type SelectionChange } from "@/lib/ranking/selection-change";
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
import { othersAsSet, reopen } from "@/test/helpers/address";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

function withOthersAsSet(query: RankingQuery): RankingQuery {
  return { ...query, leagues: othersAsSet(query.leagues) };
}

test('reopens the same Realm, Base currency, type, Leagues, "Rank by" League and League day N from the address written for a selection', async () => {
  const realm: Realm = "poe1";
  const firstDays: Record<string, string> = {
    Covens: "2026-11-20",
    Mirage: "2026-06-01",
    Affliction: "2026-01-10",
  };
  const economies = Object.fromEntries(
    Object.entries(firstDays).map(([name, firstDay]) => [
      name,
      leagueEconomy(realm, REALM_TYPES[realm], { firstDay, days: 10 }),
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
    for (const [name, firstDay] of Object.entries(firstDays)) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }

    let selection = await readSelection({ reader, realm: "poe1", params: {} });
    const unselected = [
      ...selection.leagues.current,
      ...selection.leagues.ended,
    ].find(({ checked }) => !checked);
    if (unselected === undefined)
      throw new Error("expected a League left out of the default selection");
    if (selection.query.leagues.kind === "none")
      throw new Error("expected default Leagues to be selected");
    const { rankBy: defaultRankBy, others: defaultOthers } =
      selection.query.leagues;

    const steps: readonly {
      change: SelectionChange;
      applied: Partial<RankingQuery>;
    }[] = [
      { change: { kind: "base", base: "chaos" }, applied: { base: "chaos" } },
      {
        change: { kind: "type", type: "Essence" },
        applied: { type: "Essence" },
      },
      {
        change: { kind: "check", league: unselected.name },
        applied: {
          leagues: {
            kind: "some",
            rankBy: defaultRankBy,
            others: [...defaultOthers, unselected.name],
          },
        },
      },
      {
        change: { kind: "rank-by", league: unselected.name },
        applied: {
          leagues: {
            kind: "some",
            rankBy: unselected.name,
            others: [...defaultOthers, defaultRankBy],
          },
        },
      },
      {
        change: { kind: "up-to", day: leagueDay(7) },
        applied: { upTo: leagueDay(7) },
      },
      {
        change: { kind: "low-volume", lowVolume: "shown" },
        applied: { lowVolume: "shown" },
      },
    ];
    for (const { change, applied } of steps) {
      const previous = selection.query;
      selection = await reopen(reader, selection, change);
      expect(withOthersAsSet(selection.query), change.kind).toEqual(
        withOthersAsSet({ ...previous, ...applied }),
      );
    }
  } finally {
    await reader.close();
    await store.close();
  }
});

test('moves "Rank by" to the first League still selected, in listing order, when the "Rank by" League is unchecked', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const selection = await readSelection({
      reader,
      realm: "poe1",
      params: {
        league: ["Covens", "Affliction", "Mirage"],
        rankBy: "Covens",
      },
    });
    expect(selection.query.leagues).toEqual({
      kind: "some",
      rankBy: "Covens",
      others: ["Affliction", "Mirage"],
    });
    expect(selection.leagues.ended.map(({ name }) => name)).toEqual([
      "Mirage",
      "Affliction",
    ]);
    if (selection.query.leagues.kind !== "some")
      throw new Error("expected Leagues to be selected");

    const unchecked = await reopen(reader, selection, {
      kind: "uncheck",
      league: selection.query.leagues.rankBy,
    });

    expect(unchecked.query.leagues).toEqual({
      kind: "some",
      rankBy: "Mirage",
      others: ["Affliction"],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("selects no League once the last selected League is unchecked, so the ranking answers that nothing is selected", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const selection = await readSelection({
      reader,
      realm: "poe1",
      params: { league: "Mirage", rankBy: "Mirage" },
    });
    expect(selection.query.leagues).toEqual({
      kind: "some",
      rankBy: "Mirage",
      others: [],
    });
    if (selection.query.leagues.kind !== "some")
      throw new Error("expected a League to be selected");

    const unchecked = await reopen(reader, selection, {
      kind: "uncheck",
      league: selection.query.leagues.rankBy,
    });

    expect(unchecked.query.leagues).toEqual({ kind: "none" });
    expect(await readRanking({ reader, query: unchecked.query })).toEqual({
      kind: "nothing-selected",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("writes the address after any control change under the same Realm's Exchange page with no realm parameter", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const realms: readonly Realm[] = ["poe1", "poe2"];
    for (const realm of realms) {
      const selection = await readSelection({ reader, realm, params: {} });
      if (selection.query.leagues.kind !== "some")
        throw new Error(`expected default Leagues to be selected in ${realm}`);
      const unselected = [
        ...selection.leagues.current,
        ...selection.leagues.ended,
      ].find(({ checked }) => !checked);
      if (unselected === undefined)
        throw new Error(
          `expected a League left out of the default selection in ${realm}`,
        );
      const changes: readonly SelectionChange[] = [
        { kind: "base", base: "chaos" },
        { kind: "type", type: REALM_TYPES[realm][1] },
        { kind: "check", league: unselected.name },
        { kind: "uncheck", league: selection.query.leagues.rankBy },
        { kind: "rank-by", league: unselected.name },
        { kind: "up-to", day: leagueDay(7) },
        { kind: "low-volume", lowVolume: "shown" },
        { kind: "open", item: BASE_CURRENCY_ITEMS.chaos },
        { kind: "close" },
      ];
      for (const change of changes) {
        const address = new URL(
          selectionHref({ selection, change }),
          "https://trading.example",
        );
        expect(
          {
            path: address.pathname,
            realm: address.searchParams.getAll("realm"),
          },
          `${realm} ${change.kind}`,
        ).toEqual({ path: `/${realm}`, realm: [] });
      }
    }
  } finally {
    await reader.close();
    await store.close();
  }
});
