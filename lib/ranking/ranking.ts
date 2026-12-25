import type { RankingAnswer, RankingQuery } from "@/lib/ranking/contract";
import { readExchange } from "@/lib/ranking/exchange-market";
import { rankMarket } from "@/lib/ranking/market-ranking";
import type { LeagueStore } from "@/lib/store/contract";

/** Ranks the type's items of the "Rank by" League by Change over the Window, with a rank chip per other selected League, reading the store only. */
export async function readRanking(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
}): Promise<RankingAnswer> {
  return rankMarket(await readExchange(args));
}
