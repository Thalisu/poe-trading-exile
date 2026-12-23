// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { leagueDay, type StashItemId } from "@/lib/economy/types";
import { stashOverviewSchema } from "@/lib/poe-ninja/stash-schemas";
import {
  readAddress,
  realmSwitchHref,
  selectionHref,
  stashHref,
  type AddressParams,
} from "@/lib/ranking/address";
import type {
  RankingQuery,
  RankingSelection,
  Selection,
} from "@/lib/ranking/contract";
import { readRanking } from "@/lib/ranking/ranking";
import { readSelection } from "@/lib/ranking/selection";
import type {
  SelectionChange,
  StashSelectionChange,
} from "@/lib/ranking/selection-change";
import type { StashSelection } from "@/lib/ranking/stash-contract";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import type { LeagueReader } from "@/lib/store/contract";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  stashOverview,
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
import { navbarLinks } from "@/lib/site/realm-pages";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

function addressParams(href: string): AddressParams {
  const search = new URLSearchParams(href.slice(href.indexOf("?") + 1));
  const params: Record<string, string | readonly string[]> = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    params[key] = values.length === 1 ? values[0] : values;
  }
  return params;
}

function othersAsSet(leagues: Selection): Selection {
  return leagues.kind === "none"
    ? leagues
    : { ...leagues, others: [...leagues.others].sort() };
}

function withOthersAsSet(query: RankingQuery): RankingQuery {
  return { ...query, leagues: othersAsSet(query.leagues) };
}

function stashItemId(realm: Realm, id: number): StashItemId {
  const { items } = stashOverviewSchema({ realm }).parse(
    stashOverview(realm, [{ id, name: "Listed item" }]),
  );
  return items[0].itemId;
}

function pickedOnStash({ query, askedUpTo, item }: StashSelection) {
  return {
    base: query.base,
    type: query.type,
    leagues: othersAsSet(query.leagues),
    askedUpTo,
    fewListings: query.fewListings,
    item,
  };
}

function reopen(
  reader: LeagueReader,
  selection: RankingSelection,
  change: SelectionChange,
): Promise<RankingSelection> {
  const href = selectionHref({ selection, change });
  const segment = new URL(href, "https://trading.example").pathname.slice(1);
  if (segment !== "poe1" && segment !== "poe2")
    throw new Error(`expected an Exchange page path, got ${href}`);
  return readSelection({ reader, realm: segment, params: addressParams(href) });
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

test("resets the Leagues on a Realm switch to that Realm's current League plus its previous ended one, ranked by the current one, and keeps the type when the Realm offers it", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    let selection = await readSelection({ reader, realm: "poe1", params: {} });
    const unselected = [
      ...selection.leagues.current,
      ...selection.leagues.ended,
    ].find(({ checked }) => !checked);
    if (unselected === undefined)
      throw new Error(
        "expected a PoE 1 League left out of the default selection",
      );
    selection = await reopen(reader, selection, {
      kind: "check",
      league: unselected.name,
    });
    selection = await reopen(reader, selection, {
      kind: "rank-by",
      league: unselected.name,
    });
    expect(selection.query).toMatchObject({
      realm: "poe1",
      type: "Currency",
      leagues: { rankBy: unselected.name },
    });

    const switched = await reopen(reader, selection, {
      kind: "realm",
      realm: "poe2",
    });

    expect({
      realm: switched.query.realm,
      type: switched.query.type,
      leagues: switched.query.leagues,
    }).toEqual({
      realm: "poe2",
      type: "Currency",
      leagues: {
        kind: "some",
        rankBy: "Runes of Aldur",
        others: ["Rise of the Abyssal"],
      },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("takes the Realm's first type on a Realm switch when the Realm does not offer the selected type", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const essence = await reopen(
      reader,
      await readSelection({ reader, realm: "poe1", params: {} }),
      {
        kind: "type",
        type: "Essence",
      },
    );
    expect(essence.query).toMatchObject({ realm: "poe1", type: "Essence" });

    const switched = await reopen(reader, essence, {
      kind: "realm",
      realm: "poe2",
    });

    expect({ realm: switched.query.realm, type: switched.query.type }).toEqual({
      realm: "poe2",
      type: "Currency",
    });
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

test('opens the Exchange page from its navbar link at its own type, Leagues, "Rank by", League day, low-volume switch and open item, in the Base currency carried', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const pressedFrom: AddressParams = {
      base: "chaos",
      type: REALM_TYPES.poe1[1],
      league: ["Affliction", "Mirage"],
      rankBy: "Affliction",
      upTo: "7",
      lowVolume: "shown",
      item: BASE_CURRENCY_ITEMS.chaos,
    };
    const fullSelection = await readSelection({
      reader,
      realm: "poe1",
      params: pressedFrom,
    });
    expect({
      type: fullSelection.query.type,
      leagues: fullSelection.query.leagues,
      askedUpTo: fullSelection.askedUpTo,
      lowVolume: fullSelection.query.lowVolume,
      item: fullSelection.item,
    }).toEqual({
      type: REALM_TYPES.poe1[1],
      leagues: { kind: "some", rankBy: "Affliction", others: ["Mirage"] },
      askedUpTo: leagueDay(7),
      lowVolume: "shown",
      item: BASE_CURRENCY_ITEMS.chaos,
    });

    const exchange = navbarLinks({ realm: "poe1", params: pressedFrom }).find(
      ({ ref }) => ref.page === "exchange",
    );
    if (exchange === undefined)
      throw new Error("expected an Exchange link in the PoE 1 navbar");
    const opened = await readSelection({
      reader,
      realm: "poe1",
      params: addressParams(exchange.href),
    });

    expect(opened).toEqual(
      await readSelection({ reader, realm: "poe1", params: { base: "chaos" } }),
    );
    expect({
      base: opened.query.base,
      type: opened.query.type,
      leagues: opened.query.leagues,
      askedUpTo: opened.askedUpTo,
      lowVolume: opened.query.lowVolume,
      item: opened.item,
    }).toEqual({
      base: "chaos",
      type: REALM_TYPES.poe1[0],
      leagues: { kind: "some", rankBy: "Covens", others: ["Mirage"] },
      askedUpTo: leagueDay(3),
      lowVolume: "hidden",
      item: undefined,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("reopens the Exchange page at its defaults in the same Base currency when its own navbar link is pressed from a full selection", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    let selection = await readSelection({ reader, realm: "poe2", params: {} });
    const unselected = [
      ...selection.leagues.current,
      ...selection.leagues.ended,
    ].find(({ checked }) => !checked);
    if (unselected === undefined)
      throw new Error(
        "expected a PoE 2 League left out of the default selection",
      );
    const changes: readonly SelectionChange[] = [
      { kind: "base", base: "exalted" },
      { kind: "type", type: REALM_TYPES.poe2[1] },
      { kind: "check", league: unselected.name },
      { kind: "rank-by", league: unselected.name },
      { kind: "up-to", day: leagueDay(7) },
      { kind: "low-volume", lowVolume: "shown" },
      { kind: "open", item: BASE_CURRENCY_ITEMS.exalted },
    ];
    let pressedFrom: AddressParams = {};
    for (const change of changes) {
      const href = selectionHref({ selection, change });
      pressedFrom = addressParams(href);
      selection = await readSelection({
        reader,
        realm: "poe2",
        params: pressedFrom,
      });
    }
    expect({
      base: selection.query.base,
      type: selection.query.type,
      rankBy:
        selection.query.leagues.kind === "some"
          ? selection.query.leagues.rankBy
          : undefined,
      askedUpTo: selection.askedUpTo,
      lowVolume: selection.query.lowVolume,
      item: selection.item,
    }).toEqual({
      base: "exalted",
      type: REALM_TYPES.poe2[1],
      rankBy: unselected.name,
      askedUpTo: leagueDay(7),
      lowVolume: "shown",
      item: BASE_CURRENCY_ITEMS.exalted,
    });

    const exchange = navbarLinks({ realm: "poe2", params: pressedFrom }).find(
      ({ ref }) => ref.page === "exchange",
    );
    if (exchange === undefined)
      throw new Error("expected an Exchange link in the PoE 2 navbar");
    expect(new URL(exchange.href, "https://trading.example").pathname).toBe(
      "/poe2",
    );
    const opened = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(exchange.href),
    });

    expect(opened).toEqual(
      await readSelection({
        reader,
        realm: "poe2",
        params: { base: "exalted" },
      }),
    );
    expect({
      base: opened.query.base,
      type: opened.query.type,
      leagues: opened.query.leagues,
      askedUpTo: opened.askedUpTo,
      lowVolume: opened.query.lowVolume,
      item: opened.item,
    }).toEqual({
      base: "exalted",
      type: REALM_TYPES.poe2[0],
      leagues: {
        kind: "some",
        rankBy: "Runes of Aldur",
        others: ["Rise of the Abyssal"],
      },
      askedUpTo: leagueDay(3),
      lowVolume: "hidden",
      item: undefined,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("opens the same page in the other Realm from the Realm switch, with no realm parameter", () => {
  const switches = [
    {
      from: { realm: "poe1", page: "stash" },
      to: "poe2",
      path: "/poe2/stash",
    },
    { from: { realm: "poe2", page: "exchange" }, to: "poe1", path: "/poe1" },
  ] as const;
  for (const { from, to, path } of switches) {
    const address = new URL(
      realmSwitchHref({ from, to, address: readAddress({}) }),
      "https://trading.example",
    );
    expect(
      { path: address.pathname, realm: address.searchParams.getAll("realm") },
      `${from.realm} ${from.page} to ${to}`,
    ).toEqual({ path, realm: [] });
  }
});

test('opens the other Realm\'s page from the Realm switch with the Base currency, "Up to day" N and "Show low volume" setting of the page it was pressed from', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
    const askedUpTo = leagueDay(2);
    const destinationDefaults = await readSelection({
      reader,
      realm: "poe2",
      params: {},
    });
    if (destinationDefaults.upToRange.last < askedUpTo)
      throw new Error(
        `expected PoE 2's default Leagues to reach day ${askedUpTo}, so no bound applies`,
      );

    const href = realmSwitchHref({
      from: { realm: "poe1", page: "exchange" },
      to: "poe2",
      address: readAddress({ base: "chaos", upTo: "2", lowVolume: "shown" }),
    });
    const switched = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(href),
    });

    expect({
      base: switched.query.base,
      askedUpTo: switched.askedUpTo,
      upTo: switched.query.upTo,
      lowVolume: switched.query.lowVolume,
    }).toEqual({
      base: "chaos",
      askedUpTo,
      upTo: askedUpTo,
      lowVolume: "shown",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('opens the other Realm\'s page from the Realm switch with "Up to day" at the last League day of its longest default League when the asked League day N lies past it', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const poe2Days: Record<string, number> = {
      "Runes of Aldur": 5,
      "HC Runes of Aldur": 5,
      "Rise of the Abyssal": 8,
      "Dawn of the Hunt": 30,
    };
    await syncBothRealms(store, {
      days: {
        poe1: { Covens: 15, Mirage: 25, Affliction: 25 },
        poe2: poe2Days,
      },
    });
    const destinationDefaults = await readSelection({
      reader,
      realm: "poe2",
      params: {},
    });
    if (destinationDefaults.query.leagues.kind !== "some")
      throw new Error("expected PoE 2's default Leagues to be selected");
    const { rankBy, others } = destinationDefaults.query.leagues;
    const longestDefaultLastDay = leagueDay(
      Math.max(...[rankBy, ...others].map((name) => poe2Days[name])) - 1,
    );
    const askedUpTo = leagueDay(12);
    if (
      askedUpTo <= longestDefaultLastDay ||
      askedUpTo >= poe2Days["Dawn of the Hunt"]
    )
      throw new Error(
        "expected the asked day past PoE 2's default Leagues but within a League they leave out",
      );

    const href = realmSwitchHref({
      from: { realm: "poe1", page: "exchange" },
      to: "poe2",
      address: readAddress({ upTo: String(askedUpTo) }),
    });
    const switched = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(href),
    });

    expect({
      askedUpTo: switched.askedUpTo,
      upTo: switched.query.upTo,
      lastOfRange: switched.upToRange.last,
    }).toEqual({
      askedUpTo,
      upTo: longestDefaultLastDay,
      lastOfRange: longestDefaultLastDay,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("keeps on a Realm switch a type the other Realm also has, so Currency on PoE 1's Exchange page opens PoE 2's Exchange page on Currency", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
    const address = readAddress({ type: "Currency" });
    const pages = ["exchange", "stash"] as const;
    const hrefs = pages.map((page) =>
      realmSwitchHref({ from: { realm: "poe1", page }, to: "poe2", address }),
    );

    expect(
      hrefs.map((href) =>
        new URL(href, "https://trading.example").searchParams.getAll("type"),
      ),
    ).toEqual([["Currency"], ["Currency"]]);

    const switched = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(hrefs[0]),
    });
    expect(switched.query.type).toBe("Currency");
  } finally {
    await reader.close();
    await store.close();
  }
});

test('opens the other Realm\'s default Leagues ranked by its current League, with no overview open, from the Realm switch on a page with chosen Leagues, a "Rank by" League and an open overview', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
    const pressedFromParams: AddressParams = {
      league: ["Covens", "Mirage"],
      rankBy: "Mirage",
      item: BASE_CURRENCY_ITEMS.chaos,
    };
    const pressedFrom = await readSelection({
      reader,
      realm: "poe1",
      params: pressedFromParams,
    });
    expect({
      leagues: pressedFrom.query.leagues,
      item: pressedFrom.item,
    }).toEqual({
      leagues: { kind: "some", rankBy: "Mirage", others: ["Covens"] },
      item: BASE_CURRENCY_ITEMS.chaos,
    });
    const destinationDefaults = await readSelection({
      reader,
      realm: "poe2",
      params: {},
    });

    const href = realmSwitchHref({
      from: { realm: "poe1", page: "exchange" },
      to: "poe2",
      address: readAddress(pressedFromParams),
    });
    const switched = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(href),
    });

    expect({
      leagues: switched.query.leagues,
      item: switched.item,
    }).toEqual({
      leagues: destinationDefaults.query.leagues,
      item: undefined,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("opens PoE 2's Exchange page on PoE 2's default type from the Realm switch on PoE 1's Divination Card, a type PoE 2 does not have", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
    const href = realmSwitchHref({
      from: { realm: "poe1", page: "exchange" },
      to: "poe2",
      address: readAddress({ type: "DivinationCard" }),
    });

    const switched = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(href),
    });

    expect({
      realm: switched.query.realm,
      type: switched.query.type,
      types: switched.types,
    }).toEqual({
      realm: "poe2",
      type: REALM_TYPES.poe2[0],
      types: REALM_TYPES.poe2,
    });
    const ranking = await readRanking({ reader, query: switched.query });
    expect(ranking.kind).toBe("ranked");
  } finally {
    await reader.close();
    await store.close();
  }
});

test("opens PoE 2's Exchange page in the Base currency of PoE 1's Cards page and at PoE 2's defaults from the Realm switch, whatever type, \"Up to day\" or low-volume setting the Cards address still holds", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store, {
      days: { poe2: { "Runes of Aldur": 10, "Rise of the Abyssal": 10 } },
    });
    const defaultUpTo = leagueDay(3);
    const leftoverUpTo = leagueDay(5);
    const cardsParams: AddressParams = {
      base: "chaos",
      type: "Runes",
      upTo: String(leftoverUpTo),
      lowVolume: "shown",
    };
    const leftoversInPoe2 = await readSelection({
      reader,
      realm: "poe2",
      params: cardsParams,
    });
    if (
      leftoversInPoe2.query.type !== "Runes" ||
      leftoversInPoe2.query.upTo !== leftoverUpTo ||
      leftoversInPoe2.upToRange.first > defaultUpTo ||
      leftoversInPoe2.upToRange.last <= defaultUpTo
    )
      throw new Error(
        "expected PoE 2 to offer the leftover type and reach both the leftover day and past the default day, so no bound hides a leak",
      );
    const openedWithBaseOnly = await readSelection({
      reader,
      realm: "poe2",
      params: { base: "chaos" },
    });

    const href = realmSwitchHref({
      from: { realm: "poe1", page: "cards" },
      to: "poe2",
      address: readAddress(cardsParams),
    });
    const switched = await readSelection({
      reader,
      realm: "poe2",
      params: addressParams(href),
    });

    expect(new URL(href, "https://trading.example").pathname).toBe("/poe2");
    expect({
      base: switched.query.base,
      type: switched.query.type,
      leagues: switched.query.leagues,
      upTo: switched.query.upTo,
      lowVolume: switched.query.lowVolume,
      item: switched.item,
    }).toEqual({
      base: "chaos",
      type: "Currency",
      leagues: {
        kind: "some",
        rankBy: "Runes of Aldur",
        others: ["Rise of the Abyssal"],
      },
      upTo: defaultUpTo,
      lowVolume: "hidden",
      item: undefined,
    });
    expect(switched).toEqual(openedWithBaseOnly);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("reopens the other Realm's Stash page with few listings still shown, and no low-volume setting in the address, from the Realm switch on a Stash page showing few listings", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
    const switches = [
      { from: "poe1", to: "poe2" },
      { from: "poe2", to: "poe1" },
    ] as const;
    for (const { from, to } of switches) {
      const href = realmSwitchHref({
        from: { realm: from, page: "stash" },
        to,
        address: readAddress({ fewListings: "shown" }),
      });
      const address = new URL(href, "https://trading.example");
      const switched = await readStashSelection({
        reader,
        realm: to,
        params: addressParams(href),
      });

      expect(
        {
          path: address.pathname,
          fewListings: switched.query.fewListings,
          lowVolume: address.searchParams.getAll("lowVolume"),
        },
        `${from} to ${to}`,
      ).toEqual({
        path: `/${to}/stash`,
        fewListings: "shown",
        lowVolume: [],
      });
    }
  } finally {
    await reader.close();
    await store.close();
  }
});

test("writes the address after any control change under the same Realm's Stash page, and reading it back gives the changed selection", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const realms = [
      {
        realm: "poe1",
        names: { ranked: "Affliction", other: "Mirage", unchecked: "Covens" },
      },
      {
        realm: "poe2",
        names: {
          ranked: "Dawn of the Hunt",
          other: "Rise of the Abyssal",
          unchecked: "Runes of Aldur",
        },
      },
    ] as const;
    for (const { realm, names } of realms) {
      const [, startType, otherType] = STASH_TYPES[realm];
      const openItem = stashItemId(realm, 1001);
      const otherItem = stashItemId(realm, 1002);
      const startingWith = (league: string | readonly string[]) =>
        readStashSelection({
          reader,
          realm,
          params: {
            base: "chaos",
            type: startType,
            league,
            rankBy: names.ranked,
            upTo: "40",
            fewListings: "shown",
            item: "1001",
          },
        });
      const start = await startingWith([names.other, names.ranked]);
      const oneLeague = await startingWith(names.ranked);
      const noLeague = await startingWith("");
      if (start.query.upTo === start.askedUpTo)
        throw new Error(
          `expected the asked day past the selected Leagues in ${realm}, so the bounded day cannot pass for it`,
        );
      const stored = [...start.leagues.current, ...start.leagues.ended];
      const leagueNamed = (name: string) => {
        const found = stored.find((league) => league.name === name);
        if (found === undefined)
          throw new Error(`expected ${name} to be stored in ${realm}`);
        return found.name;
      };
      const ranked = leagueNamed(names.ranked);
      const other = leagueNamed(names.other);
      const unchecked = leagueNamed(names.unchecked);

      type Picked = ReturnType<typeof pickedOnStash>;
      const startPicked: Picked = {
        base: "chaos",
        type: startType,
        leagues: { kind: "some", rankBy: ranked, others: [other] },
        askedUpTo: leagueDay(40),
        fewListings: "shown",
        item: openItem,
      };
      const steps: readonly {
        step: string;
        from?: StashSelection;
        change: StashSelectionChange;
        applied: Partial<Picked>;
      }[] = [
        {
          step: "another Base currency",
          change: { kind: "base", base: "exalted" },
          applied: { base: "exalted" },
        },
        {
          step: "another type",
          change: { kind: "type", type: otherType },
          applied: { type: otherType },
        },
        {
          step: "a League checked",
          change: { kind: "check", league: unchecked },
          applied: {
            leagues: {
              kind: "some",
              rankBy: ranked,
              others: [other, unchecked],
            },
          },
        },
        {
          step: "a League unchecked",
          change: { kind: "uncheck", league: other },
          applied: { leagues: { kind: "some", rankBy: ranked, others: [] } },
        },
        {
          step: 'the "Rank by" League unchecked',
          change: { kind: "uncheck", league: ranked },
          applied: { leagues: { kind: "some", rankBy: other, others: [] } },
        },
        {
          step: "the last League unchecked",
          from: oneLeague,
          change: { kind: "uncheck", league: ranked },
          applied: { leagues: { kind: "none" } },
        },
        {
          step: "another Base currency with no League selected",
          from: noLeague,
          change: { kind: "base", base: "exalted" },
          applied: { base: "exalted", leagues: { kind: "none" } },
        },
        {
          step: 'another "Rank by" League',
          change: { kind: "rank-by", league: other },
          applied: {
            leagues: { kind: "some", rankBy: other, others: [ranked] },
          },
        },
        {
          step: 'another "Up to day"',
          change: { kind: "up-to", day: leagueDay(50) },
          applied: { askedUpTo: leagueDay(50) },
        },
        {
          step: "few listings hidden",
          change: { kind: "few-listings", fewListings: "hidden" },
          applied: { fewListings: "hidden" },
        },
        {
          step: "another item opened",
          change: { kind: "open", item: otherItem },
          applied: { item: otherItem },
        },
        {
          step: "the open item closed",
          change: { kind: "close" },
          applied: { item: undefined },
        },
      ];
      for (const { step, from = start, change, applied } of steps) {
        const href = stashHref({ selection: from, change });
        const address = new URL(href, "https://trading.example");
        const reopened = await readStashSelection({
          reader,
          realm,
          params: addressParams(href),
        });
        const expected = { ...startPicked, ...applied };
        expect(
          {
            path: address.pathname,
            realm: address.searchParams.getAll("realm"),
            picked: pickedOnStash(reopened),
          },
          `${realm}: ${step}`,
        ).toEqual({
          path: `/${realm}/stash`,
          realm: [],
          picked: { ...expected, leagues: othersAsSet(expected.leagues) },
        });
      }
    }
  } finally {
    await reader.close();
    await store.close();
  }
});
