// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES } from "@/lib/economy/realms";
import {
  readAddress,
  realmSwitchHref,
  type AddressParams,
} from "@/lib/ranking/address";
import { readRanking } from "@/lib/ranking/ranking";
import { readSelection } from "@/lib/ranking/selection";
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
