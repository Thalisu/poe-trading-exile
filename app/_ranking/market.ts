import type { ItemId, StashItemId } from "@/lib/economy/types";
import { selectionHref, stashHref } from "@/lib/ranking/address";
import type { RankedRow, RankingSelection } from "@/lib/ranking/contract";
import type { StashAnswer, StashSelection } from "@/lib/ranking/stash-contract";

type StashRow = Extract<StashAnswer, { kind: "ranked" }>["risers"][number];

/** A row of either ranking page's tables. */
export type AnyRow = RankedRow | StashRow;

export type AnyItemId = AnyRow["item"]["itemId"];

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
    /** The tag of a row its page hides by default, and why it does. */
    readonly low: string;
    readonly lowHint: string;
  };
} = {
  exchange: {
    amount: "Volume",
    amountHint: "Average daily volume over the Window",
    low: "low volume",
    lowHint: "Traded under the volume floor over the Window",
  },
  stash: {
    amount: "Listings",
    amountHint: "Average daily listing count over the Window",
    low: "few listings",
    lowHint: "Listed under the listing floor over the Window",
  },
};
