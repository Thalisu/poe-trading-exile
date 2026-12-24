// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import {
  readAddress,
  realmSwitchHref,
  type AddressParams,
} from "@/lib/ranking/address";
import { readRanking } from "@/lib/ranking/ranking";
import { readSelection } from "@/lib/ranking/selection";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";
import { addressParams, reopen } from "@/test/helpers/address";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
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
