import { randomUUID } from "node:crypto";
import type { EconomyType, StashType } from "@/lib/economy/realms";
import type {
  IsoDay,
  ItemId,
  LeagueStanding,
  LeagueStart,
  Realm,
} from "@/lib/economy/types";
import { dayZeros } from "./day-zero";

/** One day of an item's history against the League's Core primary; `day` counts days from Day 0. */
export type HistoryDay = {
  readonly day: number;
  readonly rate: number;
  readonly volume: number;
};

/** The Core pair the flows seed: history stored against Divine, so the Divine Base currency reads it as is. */
export const corePair = {
  primary: "divine" as ItemId,
  secondary: "chaos" as ItemId,
};

/** One history day per rate, from Day 0 on, each traded at `volume`, or day `i` at `volume[i]` when it lists one per rate. */
export const daily = (
  rates: readonly number[],
  volume: number | readonly number[] = 100,
): HistoryDay[] =>
  rates.map((rate, day) => ({
    day,
    rate,
    volume: typeof volume === "number" ? volume : volume[day],
  }));

/**
 * A `secondaryHistory` over the first `days` League days with Chaos still at a hundredth of a Divine, so an item's Change
 * reads the same in the Chaos Base currency as in Divine.
 */
export const chaosAtAHundredthOver = (days: number): HistoryDay[] =>
  daily(Array.from({ length: days }, () => 0.01));

/** A League start under `corePair` whose Day 0 is `dayZero`. */
export const known = (dayZero: string) => ({
  kind: "known" as const,
  corePair,
  dayZero: dayZero as IsoDay,
});

/** The first item gains over days 0..3 and the second loses, so both the Risers and the Fallers table hold a row. */
export const oneRiserOneFaller = [
  daily([1, 1.2, 1.5, 2]),
  daily([1, 0.9, 0.7, 0.5]),
];

/** `oneRiserOneFaller` cut at day 2: the first item gains +50% over days 0..2 and the second loses -30%. */
export const oneRiserOneFallerToDayTwo = [
  daily([1, 1.2, 1.5]),
  daily([1, 0.9, 0.7]),
];

/**
 * Histories over days 0..3 for the same four items in three Leagues, keyed by League. `a` ranks item-0 (+100%) over
 * item-1 (+50%) in the Risers and item-2 (-50%) over item-3 (-20%) in the Fallers; `b` the other way round in both
 * tables, item-1 (+200%) over item-0 (+25%) and item-3 (-75%) over item-2 (-10%); `c` in `a`'s order with Changes of
 * its own, item-0 (+300%) over item-1 (+10%) and item-2 (-60%) over item-3 (-5%).
 */
export const fourItemsInThreeLeagues = {
  a: [
    daily([1, 1.2, 1.5, 2]),
    daily([1, 1.1, 1.3, 1.5]),
    daily([1, 0.9, 0.7, 0.5]),
    daily([1, 0.95, 0.9, 0.8]),
  ],
  b: [
    daily([1, 1.1, 1.2, 1.25]),
    daily([1, 1.5, 2, 3]),
    daily([1, 0.95, 0.92, 0.9]),
    daily([1, 0.8, 0.5, 0.25]),
  ],
  c: [
    daily([1, 2, 3, 4]),
    daily([1, 1.05, 1.08, 1.1]),
    daily([1, 0.8, 0.6, 0.4]),
    daily([1, 0.98, 0.96, 0.95]),
  ],
} as const;

/**
 * Day-3 points for `oneRiserOneFallerToDayTwo`, keyed by the default item ids, that flip both items once stored:
 * item-0 then falls -50% over days 0..3 and item-1 rises +100%.
 */
export const flipOnDayThree: Readonly<Record<string, readonly HistoryDay[]>> = {
  "item-0": [{ day: 3, rate: 0.5, volume: 100 }],
  "item-1": [{ day: 3, rate: 2, volume: 100 }],
};

/**
 * A current League of `realm` with its two items listed and synced on `oneRiserOneFallerToDayTwo`, whose data changed an
 * hour ago. History through day 2 only, so the Window ends on day 2 until the day-3 points from `flipOnDayThree` flip
 * both items.
 */
export function liveLeagueToDayTwo(realm: Realm): LeagueSeed {
  const [dayZero] = dayZeros(1);
  return leagueWithItems({
    realm,
    standing: "current",
    listed: 2,
    synced: 2,
    start: known(dayZero),
    histories: oneRiserOneFallerToDayTwo,
    dataChangedAt: new Date(Date.now() - 3_600_000),
  });
}

export type ItemSeed = {
  readonly itemId: string;
  /** The item id by default. */
  readonly name?: string;
  readonly type: EconomyType;
  readonly listed: boolean;
  readonly historySynced: boolean;
  /** Its artwork as poe.ninja lists it: a path on the PoE CDN, or an absolute URL on poe.ninja's asset host. */
  readonly image: string;
  /** Empty for an item with no history rows stored. */
  readonly history: readonly HistoryDay[];
};

/** An item a League's Stash pass lists; its history is stored apart, as the pass settles it. */
export type StashItemSeed = {
  readonly itemId: string;
  readonly type: StashType;
  /** The item id by default. */
  readonly name?: string;
  /** What tells it from another item of its name, such as "6 links"; none by default, an item priced as one. */
  readonly variant?: string;
};

export type LeagueSeed = {
  readonly realm: Realm;
  readonly name: string;
  readonly standing: LeagueStanding;
  readonly items: readonly ItemSeed[];
  /** When the League's data last changed; null for a League with no history stored. */
  readonly dataChangedAt: Date | null;
  /** The League's Core pair and Day 0 as stored on `leagues`. */
  readonly start: LeagueStart;
};

/**
 * A League under a name unique to this call, so flows sharing the local database never read or
 * remove each other's rows; `listed` items are listed, the first `synced` of them have their history captured.
 * `dataChangedAt` defaults to null, a League with no history stored; `start` defaults to a Core pair not read yet.
 * `histories[i]` is the i-th listed item's history, stored only under a known `start`; items past its end have none.
 * `types[i]` is the i-th listed item's type; items past its end, and the Core secondary, are Currency.
 * `images[i]` is the i-th listed item's artwork; items past its end, and the Core secondary, list `/gen/image/{itemId}.png`.
 * `itemPrefix` names the items `{itemPrefix}-{index}`, `item-{index}` by default.
 * `secondaryHistory` adds the Core secondary as one more listed, synced item with that history against the primary,
 * so the ranking can read the secondary as Base currency; the secondary then ranks among the items too.
 * `primaryName` adds the Core primary under that name as one more listed, synced Currency item with no history, as the
 * sync stores it: poe.ninja serves no history of the primary against itself.
 */
export function leagueWithItems(args: {
  realm: Realm;
  listed: number;
  synced: number;
  standing?: LeagueStanding;
  dataChangedAt?: Date;
  start?: LeagueStart;
  histories?: readonly (readonly HistoryDay[])[];
  types?: readonly EconomyType[];
  images?: readonly string[];
  itemPrefix?: string;
  secondaryHistory?: readonly HistoryDay[];
  primaryName?: string;
}): LeagueSeed {
  const { primary, secondary } =
    args.start !== undefined && args.start.kind !== "unread"
      ? args.start.corePair
      : corePair;
  // A relative path on poe.ninja's host, as its PoE 1 overviews return item art.
  const cdnPath = (itemId: string) => `/gen/image/${itemId}.png`;
  return {
    realm: args.realm,
    name: `E2E ${randomUUID()}`,
    standing: args.standing ?? "current",
    items: [
      ...Array.from({ length: args.listed }, (_, index) => {
        const itemId = `${args.itemPrefix ?? "item"}-${index}`;
        return {
          itemId,
          type: args.types?.[index] ?? "Currency",
          listed: true,
          historySynced: index < args.synced,
          image: args.images?.[index] ?? cdnPath(itemId),
          history: args.histories?.[index] ?? [],
        };
      }),
      ...(args.secondaryHistory === undefined
        ? []
        : [
            {
              itemId: secondary,
              type: "Currency" as const,
              listed: true,
              historySynced: true,
              image: cdnPath(secondary),
              history: args.secondaryHistory,
            },
          ]),
      ...(args.primaryName === undefined
        ? []
        : [
            {
              itemId: primary,
              name: args.primaryName,
              type: "Currency" as const,
              listed: true,
              historySynced: true,
              image: cdnPath(primary),
              history: [],
            },
          ]),
    ],
    dataChangedAt: args.dataChangedAt ?? null,
    start: args.start ?? { kind: "unread" },
  };
}
