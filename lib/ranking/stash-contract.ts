import type { StashType } from "@/lib/economy/realms";
import type { AverageListings, StashItem } from "@/lib/economy/types";
import type {
  ComparisonAnswerOf,
  RankingAnswerOf,
  RankingQuery,
  Standing,
} from "@/lib/ranking/contract";

export type StashQuery = Pick<
  RankingQuery,
  "realm" | "base" | "leagues" | "upTo"
> & {
  readonly type: StashType;
  readonly fewListings: "hidden" | "shown";
  readonly listingFloor: AverageListings;
};

export type StashMarket = {
  readonly type: StashType;
  readonly item: StashItem;
  readonly row: { readonly listings: AverageListings };
  readonly facts: { readonly standing: Standing };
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
