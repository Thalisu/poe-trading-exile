import { BASE_CURRENCY_ITEMS, toBaseCurrency } from "@/lib/economy/conversion";
import { volume } from "@/lib/economy/types";
import type { ExchangeMarket, RankingQuery } from "@/lib/ranking/contract";
import {
  type MarketRead,
  type MarketReading,
  readLeagues,
} from "@/lib/ranking/market";
import type { LeagueStore, RankingInputs } from "@/lib/store/contract";

/** Reads the query's Exchange type in every selected League, in the Base currency, its floor measured on Volume. */
export async function readExchange({
  reader,
  query,
}: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
}): Promise<MarketReading<ExchangeMarket>> {
  return {
    type: query.type,
    base: query.base,
    upTo: query.upTo,
    underFloor: query.lowVolume,
    measure: {
      floor: query.volumeFloor,
      row: ({ average }) => ({ volume: volume(average) }),
      facts: ({ average, standing }) => ({
        standing,
        volume: volume(average),
      }),
    },
    leagues: await readLeagues<ExchangeMarket>({
      leagues: query.leagues,
      read: async (name) =>
        exchangeRead(
          await reader.rankingInputs({
            league: { realm: query.realm, name },
            type: query.type,
            throughDay: query.upTo,
            base: BASE_CURRENCY_ITEMS[query.base],
          }),
        ),
    }),
  };
}

function exchangeRead(inputs: RankingInputs): MarketRead<ExchangeMarket> {
  if (inputs.kind === "unstarted") return { kind: "unstarted" };
  const { base, dayZero, lastDay } = inputs;
  if (base.kind === "unsynced") return { kind: "base-unsynced" };
  return {
    kind: "read",
    dayZero,
    lastDay,
    items: inputs.items.map(({ itemId, name, image, points }) => ({
      item: { itemId, name, image },
      points: toBaseCurrency({ item: points, base }).map((point) => ({
        day: point.day,
        rate: point.rate,
        amount: point.volume,
      })),
    })),
  };
}
