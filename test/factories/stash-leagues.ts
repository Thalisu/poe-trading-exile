import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import {
  indexStateLeague,
  leagueEconomy,
  leagueStashEconomy,
  pricedStashHistory,
  stashOverview,
  type PoeNinjaScenario,
  type Realm,
  type StashHistoryEntry,
  type StashItem,
} from "@/test/factories/poe-ninja";

type ServedStashItem = StashItem & {
  /** Daily prices in chaos from Day 0, null on a day nobody listed the item. */
  chaosPrices: readonly (number | null)[];
  listings: readonly number[];
};

type ServedStashLeague = {
  league: string;
  exchange: Parameters<typeof leagueEconomy>[2];
  items: readonly (StashItem & { history: readonly StashHistoryEntry[] })[];
};

/** `realm` with one current League per entry of `leagues`, each one's stash `type` listing exactly its `items`. */
export function stashLeaguesScenario({
  realm,
  type,
  leagues,
}: {
  realm: Realm;
  type: string;
  leagues: readonly ServedStashLeague[];
}): PoeNinjaScenario {
  return {
    [realm]: {
      indexState: {
        economyLeagues: leagues.map(({ league }) =>
          indexStateLeague(realm, league),
        ),
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: Object.fromEntries(
        leagues.map(({ league, exchange }) => [
          league,
          leagueEconomy(realm, REALM_TYPES[realm], exchange),
        ]),
      ),
      stash: Object.fromEntries(
        leagues.map(({ league, items }) => {
          const served = items.map(({ history, ...item }) => ({
            item,
            history,
          }));
          return [
            league,
            {
              ...leagueStashEconomy(realm, STASH_TYPES[realm]),
              [type]: {
                overview: stashOverview(
                  realm,
                  served.map(({ item }) => item),
                ),
                histories: Object.fromEntries(
                  served.map(({ item, history }) => [String(item.id), history]),
                ),
              },
            },
          ];
        }),
      ),
    },
  };
}

/** `realm` with one current League, `league`, whose stash `type` lists exactly `items`. */
export function stashLeagueScenario({
  realm,
  type,
  ...league
}: { realm: Realm; type: string } & ServedStashLeague): PoeNinjaScenario {
  return stashLeaguesScenario({ realm, type, leagues: [league] });
}

/** PoE 1 with one current League, Dawn, whose stash type `UniqueWeapon` lists exactly `items` and whose five League days (0 to 4) end on the fake clock's day. */
export function dawnScenario({
  divineInChaos,
  items,
}: {
  divineInChaos: readonly number[];
  items: readonly ServedStashItem[];
}): PoeNinjaScenario {
  return stashLeagueScenario({
    realm: "poe1",
    league: "Dawn",
    type: "UniqueWeapon",
    exchange: {
      firstDay: "2026-12-01",
      days: 5,
      dailyRatesByItem: { divine: divineInChaos },
    },
    items: items.map(({ chaosPrices, listings, ...item }) => ({
      ...item,
      history: pricedStashHistory(chaosPrices, { counts: listings }),
    })),
  });
}
