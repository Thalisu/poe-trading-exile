// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import { averageListings, leagueDay } from "@/lib/economy/types";
import { readStash } from "@/lib/ranking/stash-ranking";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  pricedStashHistory,
  type StashHistoryEntry,
} from "@/test/factories/stash";
import { dawnScenario } from "@/test/factories/stash-leagues";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";

const realm = "poe1";
const type = "UniqueWeapon";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("answers that none are synced, naming the type and the Rank by League, when that League holds no synced item of the stash type, and answers empty tables when every synced item is under the Listing floor", async () => {
  const thinType = "UniqueWeapon";
  const emptyType = "UniqueArmour";
  const exchange = leagueEconomy(realm, REALM_TYPES[realm], {
    firstDay: "2026-12-01",
    days: 5,
  });
  const stash = leagueStashEconomy(realm, STASH_TYPES[realm]);
  const withEveryHistory = (
    { overview }: (typeof stash)[string],
    history: readonly StashHistoryEntry[],
  ) => ({
    overview,
    histories: Object.fromEntries(
      overview.lines.map(({ id }) => [String(id), history]),
    ),
  });
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Dawn"),
          indexStateLeague(realm, "Dusk"),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Dawn: exchange, Dusk: exchange },
      stash: {
        Dawn: {
          ...stash,
          [thinType]: withEveryHistory(
            stash[thinType],
            pricedStashHistory([100, 120, 150, 180, 200], {
              counts: [1, 2, 3, 2, 1],
            }),
          ),
          [emptyType]: withEveryHistory(stash[emptyType], []),
        },
        Dusk: stash,
      },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk"] },
    async ({ reader, leagues: [dawn, dusk] }) => {
      const answerFor = (type: typeof thinType | typeof emptyType) =>
        readStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [dusk] },
            upTo: leagueDay(4),
            fewListings: "hidden",
            listingFloor: averageListings(10),
          },
          item: undefined,
        });

      expect(await answerFor(emptyType)).toEqual({
        kind: "none-synced",
        league: "Dawn",
        type: "UniqueArmour",
      });
      expect(await answerFor(thinType)).toMatchObject({
        kind: "ranked",
        risers: [],
        fallers: [],
      });
    },
  );
});

test("answers that the Base currency is not synced, naming it and the Rank by League, when that League holds synced items of the stash type but no history of a Base currency that is not its Pivot", async () => {
  const scenario = dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: [
      {
        id: 1001,
        name: "Starforge",
        chaosPrices: [100, 150, 200, 200, 200],
        listings: [20, 20, 20, 20, 20],
      },
    ],
  });

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answerIn = (base: "divine" | "exalted") =>
        readStash({
          reader,
          query: {
            realm,
            base,
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
            upTo: leagueDay(2),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item: undefined,
        });

      expect(await answerIn("divine")).toMatchObject({
        kind: "ranked",
        risers: [{ item: { name: "Starforge" } }],
      });
      expect(await answerIn("exalted")).toEqual({
        kind: "base-unsynced",
        league: "Dawn",
        base: "exalted",
      });
    },
  );
});

test("answers that none are synced, naming the type and the Rank by League, when that League has not started, although it holds synced items of the type", async () => {
  const exchange = { firstDay: "2026-12-03", days: 3 };
  const unstartedEconomy = leagueEconomy(realm, REALM_TYPES[realm], exchange);
  for (const pair of unstartedEconomy.Currency.details["divine-orb"].pairs)
    pair.history = [];
  const stash = leagueStashEconomy(realm, STASH_TYPES[realm]);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Dawn"),
          indexStateLeague(realm, "Dusk"),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: unstartedEconomy,
        Dusk: leagueEconomy(realm, REALM_TYPES[realm], exchange),
      },
      stash: { Dawn: stash, Dusk: stash },
    },
  };

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Dusk"] },
    async ({ store, reader, leagues: [dawn, dusk] }) => {
      const states = await store.leagueStates({ realm });
      expect(
        Object.fromEntries(
          states.map(({ league, start }) => [league.name, start.kind]),
        ),
      ).toEqual({ Dawn: "awaiting-day-zero", Dusk: "known" });
      // A complete Stash pass has settled every listed item, which is how Dawn holds synced items the site cannot read.
      const stashStore = connectStashStore({
        databaseUrl: localSupabaseDatabaseUrl,
      });
      try {
        const passes = await stashStore.stashStates({ realms: [realm] });
        expect(
          Object.fromEntries(
            passes.map(({ league, pass }) => [league.name, pass.kind]),
          ),
        ).toEqual({ Dawn: "complete", Dusk: "complete" });
      } finally {
        await stashStore.close();
      }

      const answerRankedBy = (rankBy: typeof dawn) =>
        readStash({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy, others: [] },
            upTo: leagueDay(2),
            fewListings: "shown",
            listingFloor: averageListings(0),
          },
          item: undefined,
        });

      expect(await answerRankedBy(dusk)).toMatchObject({ kind: "ranked" });
      expect(await answerRankedBy(dawn)).toEqual({
        kind: "none-synced",
        league: "Dawn",
        type: "UniqueWeapon",
      });
    },
  );
});
