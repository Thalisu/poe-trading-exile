export type Realm = "poe1" | "poe2";

export type IndexStateLeague = {
  name: string;
  url: string;
  displayName: string;
  isPrivate: boolean;
  hardcore?: boolean;
  indexed?: boolean;
};

export type IndexState = {
  economyLeagues: IndexStateLeague[];
  oldEconomyLeagues: IndexStateLeague[];
  buildLeagues: IndexStateLeague[];
};

export type ExchangeItem = {
  id: string;
  name: string;
  /** Absent on the items poe.ninja lists without an image, e.g. every PoE 1 DivinationCard. */
  image?: string;
  category: string;
  detailsId: string;
};

export type ExchangeCore = {
  items: ExchangeItem[];
  rates: Record<string, number>;
  primary: string;
  secondary: string;
};

export type ExchangeLine = {
  id: string;
  primaryValue: number;
  volumePrimaryValue: number;
  maxVolumeCurrency: string;
  maxVolumeRate: number;
  sparkline: { totalChange: number; data: number[] };
};

export type ExchangeOverview = {
  core: ExchangeCore;
  lines: ExchangeLine[];
  items: ExchangeItem[];
};

export type HistoryPoint = {
  timestamp: string;
  rate: number;
  volumePrimaryValue: number;
};

export type ExchangeDetails = {
  item: ExchangeItem;
  pairs: {
    id: string;
    rate: number;
    volumePrimaryValue: number;
    history: HistoryPoint[];
  }[];
  core: ExchangeCore;
};

/** One exchange `type` of one league: its overview and the details of every item, keyed by `detailsId`. */
export type TypeEconomy = {
  overview: ExchangeOverview;
  details: Record<string, ExchangeDetails>;
};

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

/** What poe.ninja serves for one realm: its index-state and the economy of each league, keyed by league name then type. */
export type RealmScenario = {
  indexState: IndexState;
  economies: Record<string, Record<string, TypeEconomy>>;
  /** The stash economy of each league, keyed by league name then stash type; a type left out answers 404. */
  stash?: Record<string, Record<string, StashTypeEconomy>>;
};

export type PoeNinjaScenario = Partial<Record<Realm, RealmScenario>>;

/** An index-state entry as poe.ninja lists it; PoE 2 entries also carry `hardcore` and `indexed`. */
export function indexStateLeague(
  realm: Realm,
  name: string,
  options: { isPrivate?: boolean; hardcore?: boolean } = {},
): IndexStateLeague {
  const entry: IndexStateLeague = {
    name,
    url: name.toLowerCase().replace(/[^a-z0-9]/g, ""),
    displayName: name,
    isPrivate: options.isPrivate ?? false,
  };
  if (realm === "poe2") {
    entry.hardcore = options.hardcore ?? /^(HC |Hardcore)/.test(name);
    entry.indexed = true;
  }
  return entry;
}

function exchangeItem(
  id: string,
  name: string,
  detailsId: string,
  category: string = "Currency",
): ExchangeItem {
  return {
    id,
    name,
    image: `/gen/image/${detailsId}.png`,
    category,
    detailsId,
  };
}

const coreItemsByRealm: Record<Realm, ExchangeItem[]> = {
  poe1: [
    exchangeItem("chaos", "Chaos Orb", "chaos-orb"),
    exchangeItem("divine", "Divine Orb", "divine-orb"),
  ],
  poe2: [
    exchangeItem("divine", "Divine Orb", "divine-orb"),
    exchangeItem("chaos", "Chaos Orb", "chaos-orb"),
    exchangeItem("exalted", "Exalted Orb", "exalted-orb"),
  ],
};

function exchangeCore(realm: Realm): ExchangeCore {
  return realm === "poe1"
    ? {
        items: coreItemsByRealm.poe1,
        rates: { divine: 0.005354 },
        primary: "chaos",
        secondary: "divine",
      }
    : {
        items: coreItemsByRealm.poe2,
        rates: { chaos: 32.5, exalted: 410 },
        primary: "divine",
        secondary: "chaos",
      };
}

/** The `core` of a PoE 2 stash type priced in Exalted Orbs, as a Hardcore League's can be while its exchange is in Divine Orbs. */
const exaltedStashCore: ExchangeCore = {
  items: coreItemsByRealm.poe2,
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

function dailyHistory(
  firstDay: string,
  days: number,
  rate: number,
  dailyRates?: readonly number[],
  dailyVolumes?: readonly number[],
): HistoryPoint[] {
  const start = Date.parse(`${firstDay}T00:00:00Z`);
  return Array.from({ length: dailyRates?.length ?? days }, (_, index) => ({
    timestamp: new Date(start + index * 86_400_000)
      .toISOString()
      .replace(".000Z", "Z"),
    rate: dailyRates?.[index] ?? rate * (1 + index / 100),
    volumePrimaryValue: dailyVolumes?.[index] ?? 1 + index / 10,
  })).reverse();
}

/**
 * An item's daily rates, oldest first: one history for every pair, `byPair` giving the pairs it names (by pair id)
 * a history of their own, or `rates` with the daily `volumes` every pair trades on those days.
 */
export type DailyRates =
  | readonly number[]
  | { readonly byPair: Readonly<Record<string, readonly number[]>> }
  | { readonly rates: readonly number[]; readonly volumes: readonly number[] };

function ratesOfPair(
  dailyRates: DailyRates | undefined,
  pairId: string,
): readonly number[] | undefined {
  if (dailyRates === undefined) return undefined;
  if ("byPair" in dailyRates) return dailyRates.byPair[pairId];
  return "rates" in dailyRates ? dailyRates.rates : dailyRates;
}

function volumesOf(
  dailyRates: DailyRates | undefined,
): readonly number[] | undefined {
  return dailyRates !== undefined && "volumes" in dailyRates
    ? dailyRates.volumes
    : undefined;
}

function itemDetails(
  item: ExchangeItem,
  core: ExchangeCore,
  firstDay: string,
  days: number,
  rate: number,
  dailyRates?: DailyRates,
): ExchangeDetails {
  return {
    item,
    pairs: [core.primary, core.secondary]
      .filter((pairId) => pairId !== item.id)
      .map((pairId) => {
        const history = dailyHistory(
          firstDay,
          days,
          rate,
          ratesOfPair(dailyRates, pairId),
          volumesOf(dailyRates),
        );
        return {
          id: pairId,
          rate: history[0].rate,
          volumePrimaryValue: history[0].volumePrimaryValue,
          history,
        };
      }),
    core,
  };
}

/**
 * A league's `Currency` economy as poe.ninja serves it: the realm's core items plus Orb of Alchemy,
 * each with details whose history runs daily from `firstDay` for `days` days, newest first.
 * `firstDayByItem` moves the history start of the items it names (by item id), e.g. a late item.
 * `extraItems` adds ordinary Currency items after Orb of Alchemy, each a line with details of its own rate,
 * e.g. PoE 1's Exalted Orb, which is not part of that realm's Core pair.
 * `coreItemsAsLines` also lists every core item among `lines` and `items`, as poe.ninja's Currency overview now does.
 */
export function currencyEconomy(
  realm: Realm,
  options: EconomyOptions & {
    extraItems?: { id: string; name: string; detailsId: string }[];
    coreItemsAsLines?: boolean;
  } = {},
): Record<string, TypeEconomy> {
  const firstDay = options.firstDay ?? "2026-11-20";
  const days = options.days ?? 3;
  const core = exchangeCore(realm);
  const alch = exchangeItem("alch", "Orb of Alchemy", "orb-of-alchemy");
  const extras = (options.extraItems ?? []).map(({ id, name, detailsId }) =>
    exchangeItem(id, name, detailsId),
  );
  const details: Record<string, ExchangeDetails> = {};
  for (const item of [...core.items, alch]) {
    details[item.detailsId] = itemDetails(
      item,
      core,
      options.firstDayByItem?.[item.id] ?? firstDay,
      days,
      0.0009211,
      options.dailyRatesByItem?.[item.id],
    );
  }
  extras.forEach((item, index) => {
    details[item.detailsId] = itemDetails(
      item,
      core,
      options.firstDayByItem?.[item.id] ?? firstDay,
      days,
      0.003 * (index + 1),
    );
  });
  const coreLines = options.coreItemsAsLines ? core.items : [];
  return {
    Currency: {
      overview: {
        core,
        lines: [
          {
            id: "alch",
            primaryValue: 0.0009,
            volumePrimaryValue: 1.17,
            maxVolumeCurrency: core.secondary,
            maxVolumeRate: 1086,
            sparkline: {
              totalChange: -8.2,
              data: [0, -1.5, -3, -4.1, -6, -7.3, -8.2],
            },
          },
          ...extras.map((item, index) => ({
            id: item.id,
            primaryValue: 0.003 * (index + 1),
            volumePrimaryValue: 1,
            maxVolumeCurrency: core.primary,
            maxVolumeRate: 1 / (0.003 * (index + 1)),
            sparkline: { totalChange: 0, data: [0, 0, 0] },
          })),
          ...coreLines.map((item) => ({
            id: item.id,
            primaryValue: item.id === core.primary ? 1 : 0.0009211,
            volumePrimaryValue: 1,
            maxVolumeCurrency:
              item.id === core.primary ? core.secondary : core.primary,
            maxVolumeRate: 1,
            sparkline: { totalChange: 0, data: [0, 0, 0] },
          })),
        ],
        items: [alch, ...extras, ...coreLines],
      },
      details,
    },
  };
}

type EconomyOptions = {
  firstDay?: string;
  days?: number;
  firstDayByItem?: Record<string, string>;
  /**
   * Replaces the history of the items it names (by item id), the type's own and the core items alike, with these
   * daily rates, oldest first, one day each from the item's first day; `byPair` gives each named pair its own rates,
   * and `rates` with `volumes` also sets the item's daily volumes.
   */
  dailyRatesByItem?: Record<string, DailyRates>;
};

/**
 * A league's economy of a non-`Currency` type as poe.ninja serves it: two items of the type's own,
 * whose ids derive from `type`, listed as lines, plus the realm's core block, whose items are not lines.
 * Every item, core included, has details; the type's own items trade at `rate`, distinct per type when
 * the caller passes distinct rates, while core items carry the same history as in `currencyEconomy`.
 * `extraItems` adds items of the type after its own two, each a line trading at the next distinct rate.
 * `withoutImage` lists the type's own items (by item id) poe.ninja serves with no `image` field.
 */
export function typeEconomy(
  realm: Realm,
  type: string,
  options: EconomyOptions & {
    rate?: number;
    extraItems?: { id: string; name: string; detailsId: string }[];
    withoutImage?: readonly string[];
  } = {},
): Record<string, TypeEconomy> {
  const firstDay = options.firstDay ?? "2026-11-20";
  const days = options.days ?? 3;
  const rate = options.rate ?? 0.05;
  const core = exchangeCore(realm);
  const slug = type.toLowerCase().replace(/[^a-z0-9]/g, "-");
  const own = [
    exchangeItem(`${slug}-first`, `First ${type}`, `first-${slug}`, type),
    exchangeItem(`${slug}-second`, `Second ${type}`, `second-${slug}`, type),
    ...(options.extraItems ?? []).map(({ id, name, detailsId }) =>
      exchangeItem(id, name, detailsId, type),
    ),
  ].map(({ image, ...item }) =>
    options.withoutImage?.includes(item.id) ? item : { ...item, image },
  );
  const details: Record<string, ExchangeDetails> = {};
  for (const item of core.items) {
    details[item.detailsId] = itemDetails(
      item,
      core,
      options.firstDayByItem?.[item.id] ?? firstDay,
      days,
      0.0009211,
      options.dailyRatesByItem?.[item.id],
    );
  }
  own.forEach((item, index) => {
    details[item.detailsId] = itemDetails(
      item,
      core,
      options.firstDayByItem?.[item.id] ?? firstDay,
      days,
      rate * (index + 2),
      options.dailyRatesByItem?.[item.id],
    );
  });
  return {
    [type]: {
      overview: {
        core,
        lines: own.map((item, index) => ({
          id: item.id,
          primaryValue: rate * (index + 2),
          volumePrimaryValue: 2,
          maxVolumeCurrency: core.primary,
          maxVolumeRate: 1 / (rate * (index + 2)),
          sparkline: { totalChange: 1, data: [0, 0.5, 1] },
        })),
        items: own,
      },
      details,
    },
  };
}

/**
 * A league's economy for every type in `types`: `Currency` through `currencyEconomy`, every other type
 * through `typeEconomy` with a rate of its own, so no two types serve the same history.
 */
export function leagueEconomy(
  realm: Realm,
  types: readonly string[],
  options: EconomyOptions = {},
): Record<string, TypeEconomy> {
  return Object.assign(
    {},
    ...types.map((type, index) =>
      type === "Currency"
        ? currencyEconomy(realm, options)
        : typeEconomy(realm, type, { ...options, rate: 0.05 * (index + 1) }),
    ),
  );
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
