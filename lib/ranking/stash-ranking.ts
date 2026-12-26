import {
  BASE_CURRENCY_ITEMS,
  stashToBaseCurrency,
} from "@/lib/economy/conversion";
import {
  averageListings,
  type ItemId,
  type StashItemId,
} from "@/lib/economy/types";
import type { Standing } from "@/lib/ranking/contract";
import {
  type MarketRead,
  type MarketReading,
  readLeagues,
} from "@/lib/ranking/market";
import { compareMarket } from "@/lib/ranking/market-comparison";
import { rankMarket } from "@/lib/ranking/market-ranking";
import type {
  StashAnswer,
  StashMarket,
  StashQuery,
} from "@/lib/ranking/stash-contract";
import type {
  StashInputs,
  StashInputsReader,
} from "@/lib/store/stash-contract";

/** A stash type holds thousands of items, and the page sends and draws every row it is answered. */
const ROWS_PER_TABLE = 200;

/** Ranks a stash type's items of the "Rank by" League by Change over the Window, with a rank chip per other selected League and the given row compared across them, reading the store only. Each table holds its top 200 ranks, and after them the given item's row when it ranks past those. */
export async function readStash(args: {
  reader: StashInputsReader;
  query: StashQuery;
  item: StashItemId | undefined;
}): Promise<StashAnswer> {
  const { reader, query, item } = args;
  const base = BASE_CURRENCY_ITEMS[query.base];
  const leagues = await readLeagues<StashMarket>({
    leagues: query.leagues,
    read: async (name) =>
      stashRead(
        await reader.stashInputs({
          league: { realm: query.realm, name },
          type: query.type,
          throughDay: query.upTo,
          base,
        }),
        base,
      ),
  });
  const reading: MarketReading<StashMarket> = {
    type: query.type,
    base: query.base,
    upTo: query.upTo,
    underFloor: query.fewListings,
    measure: {
      floor: query.listingFloor,
      row: ({ average }) => ({ listings: averageListings(average) }),
      facts: ({ average, standing }) => ({
        standing: listingStanding(average, standing),
      }),
    },
    leagues,
  };
  const answer = rankMarket<StashMarket>(reading);
  if (answer.kind !== "ranked") return answer;
  const isRow = [...answer.risers, ...answer.fallers].some(
    (row) => row.item.itemId === item,
  );
  const comparison =
    item !== undefined && isRow
      ? compareMarket<StashMarket>({ reading, item })
      : undefined;
  const bounded = (rows: typeof answer.risers) =>
    rows.filter(
      (row, index) => index < ROWS_PER_TABLE || row.item.itemId === item,
    );
  return {
    ...answer,
    risers: bounded(answer.risers),
    fallers: bounded(answer.fallers),
    overview: comparison?.kind === "compared" ? comparison : { kind: "closed" },
  };
}

function listingStanding(
  average: number,
  standing: Standing,
): StashMarket["facts"]["standing"] {
  if (standing.kind === "under-floor") return standing;
  const { mark } = standing;
  return {
    ...standing,
    mark:
      mark.kind === "low"
        ? mark
        : { kind: "normal", listings: averageListings(average) },
  };
}

function stashRead(inputs: StashInputs, base: ItemId): MarketRead<StashMarket> {
  if (inputs.kind !== "read") return inputs;
  const { dayZero, lastDay, rates } = inputs;
  return {
    kind: "read",
    dayZero,
    lastDay,
    items: inputs.items.map(({ item, points }) => ({
      item,
      points: stashToBaseCurrency({ points, rates, base }).map((point) => ({
        day: point.day,
        rate: point.rate,
        amount: point.listings,
      })),
    })),
  };
}
