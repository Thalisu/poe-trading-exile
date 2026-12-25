// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { STASH_TYPES } from "@/lib/economy/realms";
import { leagueDay, type StashItemId } from "@/lib/economy/types";
import { stashOverviewSchema } from "@/lib/poe-ninja/stash-schemas";
import { stashHref, readAddress, realmSwitchHref } from "@/lib/ranking/address";
import { type StashSelectionChange } from "@/lib/ranking/selection-change";
import { type StashSelection } from "@/lib/ranking/stash-contract";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import { type Realm } from "@/test/factories/poe-ninja";
import { stashOverview } from "@/test/factories/stash";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";
import { addressParams, othersAsSet } from "@/test/helpers/address";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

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
