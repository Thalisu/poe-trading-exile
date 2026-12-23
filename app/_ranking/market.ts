import type { ItemId, StashItemId } from "@/lib/economy/types";
import { selectionHref, stashHref } from "@/lib/ranking/address";
import type { RankedRow, RankingSelection } from "@/lib/ranking/contract";
import type { StashAnswer, StashSelection } from "@/lib/ranking/stash-contract";

type StashRow = Extract<StashAnswer, { kind: "ranked" }>["risers"][number];

/** A row of either ranking page's tables. */
export type AnyRow = RankedRow | StashRow;

export type AnyItemId = AnyRow["item"]["itemId"];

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
