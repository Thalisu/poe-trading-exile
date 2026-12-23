// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import { dawnScenario } from "@/test/factories/stash-leagues";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { rankedStash } from "@/test/helpers/ranked-stash";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("hides Stash items averaging under 10 listings a day over the Window by default and keeps an item averaging exactly 10", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: [
      {
        id: 1001,
        name: "Riser just under the floor",
        chaosPrices: [100, 200, 300, 500, 500],
        listings: [9, 10, 10, 10, 500],
      },
      {
        id: 1002,
        name: "Riser at the floor",
        chaosPrices: [100, 150, 180, 200, 200],
        listings: [7, 13, 8, 12, 1],
      },
      {
        id: 1003,
        name: "Faller just under the floor",
        chaosPrices: [100, 60, 30, 10, 10],
        listings: [10, 10, 10, 9, 500],
      },
      {
        id: 1004,
        name: "Faller at the floor",
        chaosPrices: [100, 90, 70, 50, 50],
        listings: [12, 8, 13, 7, 1],
      },
    ],
  });

  await withSyncedLeagues(
    { realm: "poe1", scenario, leagues: ["Dawn"] },
    async ({ reader }) => {
      const { query, item } = await readStashSelection({
        reader,
        realm: "poe1",
        params: {},
      });
      const { risers, fallers } = await rankedStash({ reader, query, item });

      expect({
        risers: risers.map((row) => row.item.name),
        fallers: fallers.map((row) => row.item.name),
      }).toEqual({
        risers: ["Riser at the floor"],
        fallers: ["Faller at the floor"],
      });
    },
  );
});

test("reads a Stash address with no selections as the Realm's first stash type, the current League plus the last ended one, ranked by the current League, up to League day 3, with few listings hidden", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store, {
      days: {
        poe1: { Covens: 8, Mirage: 12, Affliction: 20 },
        poe2: {
          "Runes of Aldur": 8,
          "HC Runes of Aldur": 8,
          "Rise of the Abyssal": 12,
          "Dawn of the Hunt": 20,
        },
      },
    });

    const defaultsOf = async (realm: "poe1" | "poe2") => {
      const { query } = await readStashSelection({ reader, realm, params: {} });
      return {
        realm: query.realm,
        base: query.base,
        type: query.type,
        leagues: query.leagues,
        upTo: query.upTo,
        fewListings: query.fewListings,
      };
    };

    expect([await defaultsOf("poe1"), await defaultsOf("poe2")]).toEqual([
      {
        realm: "poe1",
        base: "divine",
        type: "UniqueWeapon",
        leagues: { kind: "some", rankBy: "Covens", others: ["Mirage"] },
        upTo: 3,
        fewListings: "hidden",
      },
      {
        realm: "poe2",
        base: "divine",
        type: "UniqueWeapons",
        leagues: {
          kind: "some",
          rankBy: "Runes of Aldur",
          others: ["Rise of the Abyssal"],
        },
        upTo: 3,
        fewListings: "hidden",
      },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test('reads the stash type, Leagues, "Rank by" League, League day N and few-listings switch a Stash address names, taking the Realm\'s first stash type for a type the Realm does not have', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store, {
      days: { poe1: { Covens: 8, Mirage: 12, Affliction: 20 } },
    });

    const typeReadFor = async (realm: "poe1" | "poe2", type: string) => {
      const { query } = await readStashSelection({
        reader,
        realm,
        params: { type },
      });
      return query.type;
    };
    const { query: named } = await readStashSelection({
      reader,
      realm: "poe1",
      params: {
        type: "UniqueArmour",
        league: ["Covens", "Affliction"],
        rankBy: "Affliction",
        upTo: "5",
        fewListings: "shown",
      },
    });

    expect({
      named: {
        type: named.type,
        leagues: named.leagues,
        upTo: named.upTo,
        fewListings: named.fewListings,
      },
      exchangeTypeInPoe1: await typeReadFor("poe1", "Currency"),
      poe1TypeInPoe2: await typeReadFor("poe2", "UniqueWeapon"),
    }).toEqual({
      named: {
        type: "UniqueArmour",
        leagues: { kind: "some", rankBy: "Affliction", others: ["Covens"] },
        upTo: 5,
        fewListings: "shown",
      },
      exchangeTypeInPoe1: "UniqueWeapon",
      poe1TypeInPoe2: "UniqueWeapons",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("reads the open item of a Stash address that is no whole number, such as an Exchange item's id, as no open item", async () => {
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const openItemFor = async (item: string) => {
      const selection = await readStashSelection({
        reader,
        realm: "poe1",
        params: { item },
      });
      return selection.item;
    };

    expect({
      stashItemId: await openItemFor("1001"),
      exchangeItemId: await openItemFor("divine"),
      digitsThenLetter: await openItemFor("1001a"),
      decimal: await openItemFor("10.5"),
    }).toEqual({
      stashItemId: "1001",
      exchangeItemId: undefined,
      digitsThenLetter: undefined,
      decimal: undefined,
    });
  } finally {
    await reader.close();
  }
});
