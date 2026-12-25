// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { leagueDay } from "@/lib/economy/types";
import {
  readAddress,
  realmSwitchHref,
  type AddressParams,
} from "@/lib/ranking/address";
import { readSelection } from "@/lib/ranking/selection";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";
import { addressParams } from "@/test/helpers/address";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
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
