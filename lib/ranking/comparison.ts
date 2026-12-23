import type { ItemId } from "@/lib/economy/types";
import type {
  ComparisonAnswer,
  ExchangeMarket,
  RankingQuery,
} from "@/lib/ranking/contract";
import { readExchange } from "@/lib/ranking/exchange-market";
import { compareMarket } from "@/lib/ranking/market-comparison";
import type { LeagueStore } from "@/lib/store/contract";

/** Compares one item of the ranked type across every selected League over the query's Window, reading the store only. */
export async function readComparison(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
  item: ItemId;
}): Promise<ComparisonAnswer> {
  return compareMarket<ExchangeMarket>({
    reading: await readExchange(args),
    item: args.item,
  });
}
