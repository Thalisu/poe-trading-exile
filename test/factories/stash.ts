import { exchangeCore } from "@/test/factories/exchange-core";
import { type ExchangeCore, type Realm } from "@/test/factories/poe-ninja";

/** The fields of a stash line that say which item it prices; poe.ninja leaves out the ones that do not apply. */
type StashLineIdentity = {
  id: number;
  name: string;
  /** Absolute, on `https://web.poecdn.com`, unlike the exchange's image paths. */
  icon?: string;
  variant?: string;
  links?: number;
  baseType?: string;
  levelRequired?: number;
  detailsId: string;
};

export type Poe1StashLine = StashLineIdentity & {
  chaosValue: number;
  count: number;
  listingCount: number;
};

export type Poe2StashLine = StashLineIdentity & {
  /** The name and base type spelled out, not the id the item is asked for by: that is `id`. */
  itemId: string;
  primaryValue: number;
  listingCount: number;
};

/** PoE 1's stash overview carries no `core`; PoE 2's does, though it may leave it out of a type it lists nothing for. */
export type StashOverview =
  { lines: Poe1StashLine[] } | { core?: ExchangeCore; lines: Poe2StashLine[] };

/** One day poe.ninja priced a stash item; a day nobody listed it has no entry. */
export type StashHistoryEntry = {
  count: number;
  value: number;
  /** Counted back from the day the answer was generated, or from an ended league's last day. */
  daysAgo: number;
};

/** One stash `type` of one league: its overview and, oldest entry first, the history of each item, keyed by item id; an item left out answers 404. */
export type StashTypeEconomy = {
  overview: StashOverview;
  histories?: Record<string, readonly StashHistoryEntry[]>;
};

/** The `core` of a PoE 2 stash type priced in Exalted Orbs, as a Hardcore League's can be while its exchange is in Divine Orbs. */
const exaltedStashCore: ExchangeCore = {
  items: exchangeCore("poe2").items,
  rates: { divine: 0.002439, chaos: 0.07927 },
  primary: "exalted",
  secondary: "chaos",
};

/** An item to list in a stash overview; `image` is its path on the PoE CDN, left out for an item served with no icon. */
export type StashItem = Omit<StashLineIdentity, "icon" | "detailsId"> & {
  image?: string;
};

/**
 * A stash type's overview as poe.ninja serves it for `realm`: one line per item, in the order given.
 * `poe2PricedIn` is the currency a PoE 2 overview's `core` names as its prices' (default "divine"), or null to
 * serve no `core`; PoE 1's overview names none either way.
 */
export function stashOverview(
  realm: Realm,
  items: readonly StashItem[],
  {
    poe2PricedIn = "divine",
  }: { poe2PricedIn?: "divine" | "exalted" | null } = {},
): StashOverview {
  const lines = items.map(({ image, ...item }, index) => ({
    ...item,
    ...(image === undefined ? {} : { icon: `https://web.poecdn.com${image}` }),
    detailsId: [
      item.name,
      item.variant,
      item.baseType,
      item.links && `${item.links}l`,
      item.levelRequired,
    ]
      .filter((part) => part !== undefined)
      .join("-")
      .toLowerCase()
      .replace(/'/g, "")
      .replace(/[^a-z0-9]+/g, "-"),
    listingCount: 35 + index,
  }));
  return realm === "poe1"
    ? {
        lines: lines.map((line, index) => ({
          ...line,
          chaosValue: 100 * (index + 1),
          count: 19 + index,
        })),
      }
    : {
        ...(poe2PricedIn === null
          ? {}
          : {
              core:
                poe2PricedIn === "exalted"
                  ? exaltedStashCore
                  : exchangeCore(realm),
            }),
        lines: lines.map((line, index) => ({
          ...line,
          itemId: [line.name, line.baseType].filter(Boolean).join(" "),
          primaryValue: 100 * (index + 1),
        })),
      };
}

type LeagueStashOptions = {
  days?: number;
  rate?: number;
  extraItemsByType?: Record<string, readonly StashItem[]>;
  historiesByItem?: Record<string, readonly StashHistoryEntry[]>;
};

/**
 * A stash item's history over `days` days, its price rising 1% a day. Every third item from the first is priced daily,
 * every third from the second misses the day before the last, and every third from the third starts a day late.
 */
function stashHistory(
  position: number,
  days: number,
  rate: number,
  count: number,
): StashHistoryEntry[] {
  return Array.from({ length: days }, (_, index) => ({
    count: count + index,
    value: rate * (1 + index / 100),
    daysAgo: days - 1 - index,
  })).filter(
    ({ daysAgo }) =>
      !(position % 3 === 1 && daysAgo === 1) &&
      !(position % 3 === 2 && daysAgo === days - 1),
  );
}

/**
 * A stash item's history from its daily prices as served, oldest first up to the league's last day, null on a day nobody listed it.
 * `counts` gives each of those days its listing count (default: 20 on the first, one more each day); a null day's count is not served.
 */
export function pricedStashHistory(
  prices: readonly (number | null)[],
  { counts }: { counts?: readonly number[] } = {},
): StashHistoryEntry[] {
  if (counts !== undefined && counts.length !== prices.length)
    throw new Error("a priced history needs one listing count per day");
  return prices.flatMap((value, index) =>
    value === null
      ? []
      : [
          {
            count: counts?.[index] ?? 20 + index,
            value,
            daysAgo: prices.length - 1 - index,
          },
        ],
  );
}

/**
 * A PoE 2 stash item's history when its type's prices went from Exalted to Divine Orbs: `divinePrices` are its real
 * daily prices in Divine Orbs, oldest first from `firstDay` to the league's last day, null on a day nobody listed it.
 * Days up to `lastExaltedDay` are served in Exalted Orbs, at that day's `exaltedPerDivine` (same days, same order).
 */
export function switchingStashHistory(
  divinePrices: readonly (number | null)[],
  {
    firstDay,
    lastExaltedDay,
    exaltedPerDivine,
  }: {
    firstDay: string;
    lastExaltedDay: string;
    exaltedPerDivine: readonly number[];
  },
): StashHistoryEntry[] {
  if (divinePrices.length !== exaltedPerDivine.length)
    throw new Error("a switching history needs one exalted rate per day");
  const exaltedDays =
    (Date.parse(lastExaltedDay) - Date.parse(firstDay)) / 86_400_000 + 1;
  return pricedStashHistory(
    divinePrices.map((price, index) =>
      price !== null && index < exaltedDays
        ? price * exaltedPerDivine[index]
        : price,
    ),
  );
}

/**
 * A league's stash economy for every type in `types`: three items per type, the ids of the type at position `t`
 * being 1000 * (t + 1) + 1 to + 3, so none repeats across types, each with prices and listing counts of its own.
 * Histories run over the `days` days (default 3, at least 3, as many as `leagueEconomy` serves by default) up to the
 * league's last day, one item of each type missing a day and one starting a day late; keep `days` within the league's
 * exchange history. `rate` scales every price, so two leagues can serve the same items at different prices.
 * `extraItemsByType` adds items to the types it names, after their own three; their ids must be unused.
 * `historiesByItem` replaces the history of the items it names (by item id), oldest entry first.
 */
export function leagueStashEconomy(
  realm: Realm,
  types: readonly string[],
  options: LeagueStashOptions = {},
): Record<string, StashTypeEconomy> {
  const days = options.days ?? 3;
  const rate = options.rate ?? 10;
  return Object.fromEntries(
    types.map((type, typePosition) => {
      const items: StashItem[] = [
        ...["First", "Second", "Third"].map((ordinal, position) => ({
          id: 1000 * (typePosition + 1) + position + 1,
          name: `${ordinal} ${type}`,
          image: `/gen/image/${ordinal}-${type}.png`.toLowerCase(),
        })),
        ...(options.extraItemsByType?.[type] ?? []),
      ];
      const histories = Object.fromEntries(
        items.map(({ id }, position) => {
          const nth = 10 * typePosition + position + 1;
          return [
            String(id),
            options.historiesByItem?.[id] ??
              stashHistory(position, days, rate * nth, 10 + nth),
          ];
        }),
      );
      return [type, { overview: stashOverview(realm, items), histories }];
    }),
  );
}
