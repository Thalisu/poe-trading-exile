import type {
  IsoDay,
  ItemId,
  LeagueRef,
  Rate,
  StashItemId,
  StashPoint,
} from "@/lib/economy/types";
import type { Etag, StashHistoryAnswer } from "@/lib/poe-ninja/client";
import type { PendingStashType, StashStore } from "@/lib/store/stash-contract";
import { settleStashCurrencies } from "@/lib/sync/stash-currencies";

const SAMPLE_SIZE = 20;

/** `items` thinned to at most SAMPLE_SIZE, spread evenly over their order. */
function sampleOf<T>(items: readonly T[]): readonly T[] {
  if (items.length <= SAMPLE_SIZE) return items;
  return Array.from(
    { length: SAMPLE_SIZE },
    (_, index) => items[Math.floor((index * items.length) / SAMPLE_SIZE)],
  );
}

/** `failed`: the request rejected, so the item is left pending. */
export type HistoryRead = StashHistoryAnswer | { readonly kind: "failed" };

export type ReadHistory = (args: {
  itemId: StashItemId;
  etag: Etag | null;
}) => Promise<HistoryRead>;

export type CurrencyOn = (day: IsoDay) => ItemId | undefined;

function reachesDay(
  histories: readonly (readonly StashPoint[])[],
  latestDay: IsoDay,
): boolean {
  return histories.some((points) => points.some(({ day }) => day >= latestDay));
}

export type TypeCurrencies = {
  /** Answers already read to settle the currencies, not to be asked for again. */
  readonly answers: ReadonlyMap<StashItemId, HistoryRead>;
  readonly currencies: ReadonlyMap<IsoDay, ItemId>;
  /** A sample request failed, so a later run may settle a day `currencies` lacks. */
  readonly partial: boolean;
};

async function sampledCurrencies(args: {
  pending: PendingStashType;
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
}): Promise<TypeCurrencies> {
  const { pending, latestDay, divinePerExalted, readHistory } = args;
  const answers = new Map<StashItemId, HistoryRead>();
  const histories: (readonly StashPoint[])[] = [];
  for (const { itemId } of sampleOf(pending.items)) {
    // An "unchanged" answer would show no prices.
    const answer = await readHistory({ itemId, etag: null });
    answers.set(itemId, answer);
    if (answer.kind === "fresh") histories.push(answer.value);
  }
  const partial = [...answers.values()].some(({ kind }) => kind === "failed");
  // `pricedIn` holds for the latest day only, and a failed request may be the one holding it.
  const currencies = settleStashCurrencies({
    histories,
    pricedIn:
      partial && !reachesDay(histories, latestDay) ? null : pending.pricedIn,
    known: pending.dayCurrencies ?? new Map<IsoDay, ItemId>(),
    divinePerExalted,
  });
  return { answers, currencies, partial };
}

/** A PoE 2 type's currencies for the running pass: the ones its earlier runs recorded and the ones a sample of its pending items adds, recorded together. */
export async function passCurrencies(args: {
  league: LeagueRef;
  pending: PendingStashType;
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
  store: StashStore;
}): Promise<TypeCurrencies> {
  const { league, pending, store } = args;
  const sampled = await sampledCurrencies(args);
  await store.recordDayCurrencies({
    league,
    type: pending.type,
    currencies: sampled.currencies,
  });
  return sampled;
}

/** A PoE 2 type's currencies settled again with `args.histories` beside the sampled answers; records the days that are the type's own. */
export async function resettledCurrencies(args: {
  league: LeagueRef;
  pending: PendingStashType;
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  answers: ReadonlyMap<StashItemId, HistoryRead>;
  typeCurrencies: ReadonlyMap<IsoDay, ItemId>;
  leagueCurrencies: ReadonlyMap<IsoDay, ItemId>;
  histories: ReadonlyMap<StashItemId, readonly StashPoint[]>;
  store: StashStore;
}): Promise<CurrencyOn> {
  const { pending, typeCurrencies, leagueCurrencies } = args;
  // By item, as a sampled history counted twice would agree with itself.
  const byItem = new Map(args.histories);
  for (const [itemId, answer] of args.answers) {
    if (answer.kind === "fresh") byItem.set(itemId, answer.value);
  }
  const histories = [...byItem.values()];
  const currencies = settleStashCurrencies({
    histories,
    pricedIn: reachesDay(histories, args.latestDay) ? pending.pricedIn : null,
    known: new Map([...leagueCurrencies, ...typeCurrencies]),
    divinePerExalted: args.divinePerExalted,
  });
  await args.store.recordDayCurrencies({
    league: args.league,
    type: pending.type,
    currencies: new Map(
      [...currencies].filter(
        ([day]) => typeCurrencies.has(day) || !leagueCurrencies.has(day),
      ),
    ),
  });
  return (day) => currencies.get(day);
}
