import type { ItemId, StashItemId } from "@/lib/economy/types";
import { selectionHref, stashHref } from "@/lib/ranking/address";
import type {
  ComparisonAnswer,
  RankedRow,
  RankingSelection,
} from "@/lib/ranking/contract";
import type { StashAnswer, StashSelection } from "@/lib/ranking/stash-contract";
import type {
  DataAge,
  LeagueItems,
  LeagueStatus,
  StashItems,
} from "@/lib/sync-status/contract";

type StashRanked = Extract<StashAnswer, { kind: "ranked" }>;

/** A row of either ranking page's tables. */
export type AnyRow = RankedRow | StashRanked["risers"][number];

export type AnyItemId = AnyRow["item"]["itemId"];

/** One item of either page compared across every selected League. */
export type AnyComparison =
  | Extract<ComparisonAnswer, { kind: "compared" }>
  | Extract<StashRanked["overview"], { kind: "compared" }>;

export type AnyLeagueComparison = AnyComparison["leagues"][number];

/** What sets the item apart from another of the same name, e.g. "6 links"; null when nothing does, as for every Exchange item. */
export function variantOf(item: AnyRow["item"]): string | null {
  return "variant" in item ? item.variant : null;
}

/** The item in words alone, for a label no tag stands beside: "Kaom's Heart, 6 links". */
export function itemLabel(item: AnyRow["item"]): string {
  const variant = variantOf(item);
  return variant === null ? item.name : `${item.name}, ${variant}`;
}

/** The selection a ranking page stands at, told apart by what it ranks. */
export type PageSelection =
  | { readonly market: "exchange"; readonly selection: RankingSelection }
  | { readonly market: "stash"; readonly selection: StashSelection };

/** How far a League's items of the page's market are captured: the Stash is synced apart from the Exchange. */
export function itemsOn(
  market: PageSelection["market"],
  status: LeagueStatus,
): LeagueItems | StashItems {
  return market === "stash" ? status.stash : status.items;
}

/** How old a League's data of the page's market is; the Stash counts from the end of its last full pass, whatever pass runs now. */
export function ageOn(
  market: PageSelection["market"],
  { stash, age }: LeagueStatus,
): DataAge {
  if (market === "exchange") return age;
  return stash.kind === "synced"
    ? { kind: "aged", ms: stash.ms }
    : { kind: "none" };
}

/** The page's address with `item`'s overview open, or with none open. */
export function overviewHref(
  page: PageSelection,
  item: AnyItemId | undefined,
): string {
  switch (page.market) {
    case "exchange":
      return selectionHref({
        selection: page.selection,
        change:
          item === undefined
            ? { kind: "close" }
            : { kind: "open", item: item as ItemId },
      });
    case "stash":
      return stashHref({
        selection: page.selection,
        change:
          item === undefined
            ? { kind: "close" }
            : { kind: "open", item: item as StashItemId },
      });
  }
}

/** What each market measures an item by, in the page's own words: the Exchange counts trades, the Stash counts listings. */
export const MARKET_COPY: {
  readonly [M in PageSelection["market"]]: {
    readonly amount: string;
    readonly amountHint: string;
    /** The switch that shows the rows its page hides by default. */
    readonly floorSwitch: string;
    /** The tag of a row its page hides by default, and why it does. */
    readonly low: string;
    readonly lowHint: string;
    /** Why an item has no standing in a League: it is there under the floor, or not there at all. */
    readonly underFloor: string;
    readonly absent: string;
    /** What to do about a type with nothing synced yet. */
    readonly noneSynced: string;
  };
} = {
  exchange: {
    amount: "Volume",
    amountHint: "Average daily volume over the Window",
    floorSwitch: "Show low volume",
    low: "low volume",
    lowHint: "Traded under the volume floor over the Window",
    underFloor: "Under the volume floor",
    absent: "Not traded",
    noneSynced:
      "The sync stores each league type by type, Currency first. Pick another type or league meanwhile.",
  },
  stash: {
    amount: "Listings",
    amountHint: "Average daily listing count over the Window",
    floorSwitch: "Show few listings",
    low: "few listings",
    lowHint: "Listed under the listing floor over the Window",
    underFloor: "Under the listing floor",
    absent: "Not listed",
    noneSynced:
      "The sync stores Stash items after Exchange items, type by type. Pick another type or league meanwhile.",
  },
};
