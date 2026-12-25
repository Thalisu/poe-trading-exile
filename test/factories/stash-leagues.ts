import type { rankedStash } from "@/test/helpers/ranked-stash";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
  type RealmScenario,
} from "@/test/factories/poe-ninja";
import {
  leagueStashEconomy,
  pricedStashHistory,
  stashOverview,
  type StashHistoryEntry,
  type StashItem,
  switchingStashHistory,
  type StashTypeEconomy,
} from "@/test/factories/stash";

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

export const poe2TypesListingNothing = (): Record<string, StashTypeEconomy> =>
  Object.fromEntries(
    STASH_TYPES.poe2.map((type) => [
      type,
      { overview: stashOverview("poe2", []) },
    ]),
  );

/** A PoE 2 stash type whose items' prices all went from Exalted to Divine Orbs after `lastExaltedDay`; see `switchingStashHistory`. */
export function switchingType(
  change: Parameters<typeof switchingStashHistory>[1],
  items: readonly {
    id: number;
    name: string;
    divinePrices: readonly (number | null)[];
  }[],
): StashTypeEconomy {
  return {
    overview: stashOverview(
      "poe2",
      items.map(({ id, name }) => ({ id, name })),
    ),
    histories: Object.fromEntries(
      items.map(({ id, divinePrices }) => [
        String(id),
        switchingStashHistory(divinePrices, change),
      ]),
    ),
  };
}

/** A PoE 2 League of `days` days (default 8, at most 8, at least 4 to reach `lastExaltedDay`), up to `lastDay`, over which `exaltedPerDivine` holds; the same League served on a later day has more of the same days. `stashOf` gives the stash types that list items, from the change to Divine Orbs after `lastExaltedDay` that `switchingType` takes; every other type lists nothing. */
export function switchingLeague(
  stashOf: (
    change: Parameters<typeof switchingType>[0],
  ) => Record<string, StashTypeEconomy>,
  { days = 8 }: { days?: number } = {},
) {
  const league = "HC Runes of Aldur";
  const firstDay = "2026-11-28";
  const lastExaltedDay = "2026-12-01";
  const lastDay = new Date(Date.parse(firstDay) + (days - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const exaltedPerDivine = [78, 79, 80.5, 80, 81, 80, 79.5, 81].slice(0, days);

  const stash: Record<string, StashTypeEconomy> = {
    ...poe2TypesListingNothing(),
    ...stashOf({ firstDay, lastExaltedDay, exaltedPerDivine }),
  };

  const scenario: PoeNinjaScenario = {
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", league)],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        [league]: leagueEconomy("poe2", REALM_TYPES.poe2, {
          firstDay,
          days,
          dailyRatesByItem: {
            exalted: {
              byPair: { divine: exaltedPerDivine.map((rate) => 1 / rate) },
            },
          },
        }),
      },
      stash: { [league]: stash },
    },
  };

  return { league, lastExaltedDay, lastDay, stash, scenario };
}

/** A PoE 2 League whose every price went from Exalted to Divine Orbs after `lastExaltedDay`: UniqueArmours lists one item, too few to settle its own days, and UniqueWeapons four. `jewelsLastExaltedDay` adds three UniqueJewels items whose prices went to Divine Orbs after that day instead. */
export function leagueWithSingleArmour({
  jewelsLastExaltedDay,
}: { jewelsLastExaltedDay?: string } = {}) {
  return switchingLeague((change) => ({
    UniqueArmours: switchingType(change, [
      {
        id: 101,
        name: "Only Helmet",
        divinePrices: [5, 5.2, 4.9, 5.1, 5.4, 5.2, 5, 4.8],
      },
    ]),
    UniqueWeapons: switchingType(change, [
      {
        id: 1,
        name: "Steady Bow",
        divinePrices: [2, 2.2, 2.1, 2.3, 2.2, 2.4, 2.3, 2.1],
      },
      {
        id: 2,
        name: "Cheap Bow",
        divinePrices: [0.05, 0.055, 0.05, 0.046, 0.05, 0.053, 0.05, 0.047],
      },
      {
        id: 3,
        name: "Steady Mace",
        divinePrices: [0.4, 0.38, 0.42, 0.45, 0.41, 0.39, 0.36, 0.4],
      },
      {
        id: 4,
        name: "Dear Staff",
        divinePrices: [12, 13, 12.5, 11.5, 12, 13.5, 14, 13],
      },
    ]),
    ...(jewelsLastExaltedDay !== undefined && {
      UniqueJewels: switchingType(
        { ...change, lastExaltedDay: jewelsLastExaltedDay },
        [
          {
            id: 201,
            name: "Steady Ruby",
            divinePrices: [1.5, 1.4, 1.6, 1.5, 1.45, 1.6, 1.7, 1.6],
          },
          {
            id: 202,
            name: "Cheap Emerald",
            divinePrices: [0.7, 0.75, 0.72, 0.68, 0.7, 0.74, 0.7, 0.66],
          },
          {
            id: 203,
            name: "Dear Sapphire",
            divinePrices: [20, 21, 19, 20, 22, 23, 21, 20],
          },
        ],
      ),
    }),
  }));
}

export const servedLeagues = (
  realm: Realm,
  { current, ended = [] }: { current: string[]; ended?: string[] },
): RealmScenario => {
  const leagues = [...current, ...ended];
  return {
    indexState: {
      economyLeagues: current.map((name) => indexStateLeague(realm, name)),
      oldEconomyLeagues: ended.map((name) => indexStateLeague(realm, name)),
      buildLeagues: [],
    },
    economies: Object.fromEntries(
      leagues.map((name) => [
        name,
        leagueEconomy(realm, REALM_TYPES[realm], {
          firstDay: "2026-11-28",
          days: 8,
        }),
      ]),
    ),
    stash: Object.fromEntries(
      leagues.map((name) => [
        name,
        leagueStashEconomy(realm, STASH_TYPES[realm]),
      ]),
    ),
  };
};

/** 205 Risers and 205 Fallers: on Day 2 the strongest ranks first and "Riser 3" 203rd, on Day 1 the order is reversed. */
export const scenarioOf205RowsPerTable = () =>
  dawnScenario({
    divineInChaos: [100, 100, 100, 100, 100],
    items: Array.from({ length: 205 }, (_, index) => index + 1).flatMap(
      (strength) => [
        {
          id: 1000 + strength,
          name: `Riser ${strength}`,
          chaosPrices: [1000, 1206 - strength, 1000 + strength, 1000, 1000],
          listings: [20, 20, 20, 20, 20],
        },
        {
          id: 2000 + strength,
          name: `Faller ${strength}`,
          chaosPrices: [1000, 794 + strength, 1000 - strength, 1000, 1000],
          listings: [20, 20, 20, 20, 20],
        },
      ],
    ),
  });

export const top200 = (name: "Riser" | "Faller") =>
  Array.from({ length: 200 }, (_, index) => ({
    name: `${name} ${205 - index}`,
    rank: index + 1,
  }));

export const namedRanks = (
  rows: Awaited<ReturnType<typeof rankedStash>>["risers"],
) => rows.map(({ item, rank }) => ({ name: item.name, rank }));
