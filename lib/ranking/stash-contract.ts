import type { StashType } from "@/lib/economy/realms";
import type {
  AverageListings,
  StashItem,
  StashItemId,
} from "@/lib/economy/types";
import type {
  ComparisonAnswerOf,
  RankingAnswerOf,
  RankingQuery,
  RankingSelection,
  StandingOf,
} from "@/lib/ranking/contract";

export type StashQuery = Pick<
  RankingQuery,
  "realm" | "base" | "leagues" | "upTo"
> & {
  readonly type: StashType;
  readonly fewListings: "hidden" | "shown";
  readonly listingFloor: AverageListings;
};

export type StashSelection = Pick<
  RankingSelection,
  "leagues" | "upToRange" | "askedUpTo"
> & {
  readonly query: StashQuery;
  readonly types: readonly StashType[];
  readonly item: StashItemId | undefined;
};

/** The count exists only on an item at or over the Listing floor, so none can be read for one under it. */
type ListingMark =
  | { readonly kind: "normal"; readonly listings: AverageListings }
  | { readonly kind: "low" };

export type StashMarket = {
  readonly type: StashType;
  readonly item: StashItem;
  readonly row: { readonly listings: AverageListings };
  readonly facts: { readonly standing: StandingOf<ListingMark> };
};

type MarketAnswer = RankingAnswerOf<StashMarket>;

export type StashAnswer =
  | Exclude<MarketAnswer, { readonly kind: "ranked" }>
  | (Extract<MarketAnswer, { readonly kind: "ranked" }> & {
      readonly overview:
        | { readonly kind: "closed" }
        | Extract<
            ComparisonAnswerOf<StashMarket>,
            { readonly kind: "compared" }
          >;
    });
