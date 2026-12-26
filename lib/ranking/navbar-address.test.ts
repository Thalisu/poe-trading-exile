// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import { selectionHref, type AddressParams } from "@/lib/ranking/address";
import { readSelection } from "@/lib/ranking/selection";
import { type SelectionChange } from "@/lib/ranking/selection-change";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";
import { navbarLinks } from "@/lib/site/realm-pages";
import { addressParams } from "@/test/helpers/address";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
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
