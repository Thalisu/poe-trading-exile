import type { StashType } from "@/lib/economy/realms";
import type {
  IsoDay,
  LeagueRef,
  Rate,
  StashItemId,
  StashPoint,
} from "@/lib/economy/types";
import type { PendingStashType, StashStore } from "@/lib/store/stash-contract";
import { agreedCurrencies } from "@/lib/sync/stash-currencies";
import {
  passCurrencies,
  resettledCurrencies,
  type CurrencyOn,
  type HistoryRead,
  type ReadHistory,
  type TypeCurrencies,
} from "@/lib/sync/stash-day-currencies";

/** One stash type's pending items, ready to be recorded. */
export type PricedStashType = {
  readonly pending: PendingStashType;
  /** Answers already read to settle the currencies, not to be asked for again. */
  readonly answers: ReadonlyMap<StashItemId, HistoryRead>;
  readonly currencyOn: CurrencyOn;
  /** Whether a later run may settle a day `currencyOn` has no currency for. */
  readonly mayYetSettle: (day: IsoDay) => boolean;
  /** `currencyOn` settled again with `histories` beside the sampled ones. */
  readonly settleAgain: (
    histories: ReadonlyMap<StashItemId, readonly StashPoint[]>,
  ) => Promise<CurrencyOn>;
};

/** Every type's currencies are settled before any item is priced, as one type's unsettled day takes the others'. A type left with no currency by failed requests is left out. */
export async function poe2StashTypes(args: {
  league: LeagueRef;
  pendingTypes: readonly PendingStashType[];
  /** The last day of an ended League, today for a current one. */
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  historyReader: (type: StashType) => ReadHistory;
  store: StashStore;
}): Promise<readonly PricedStashType[]> {
  const {
    league,
    pendingTypes,
    latestDay,
    divinePerExalted,
    historyReader,
    store,
  } = args;
  const settled: (TypeCurrencies & { pending: PendingStashType })[] = [];
  for (const pending of pendingTypes) {
    const currencies = await passCurrencies({
      league,
      pending,
      latestDay,
      divinePerExalted,
      readHistory: historyReader(pending.type),
      store,
    });
    settled.push({ pending, ...currencies });
  }
  // From the store: a resumed pass has no pending item of the types an earlier run recorded in full.
  const recorded = await store.settledDayCurrencies({ league });
  const leagueCurrencies = agreedCurrencies(recorded);
  const settledDays = new Set(recorded.flatMap((days) => [...days.keys()]));
  const anyPartial = settled.some(({ partial }) => partial);
  return settled
    .filter(({ currencies, partial }) => !partial || currencies.size > 0)
    .map(({ pending, answers, currencies, partial }) => ({
      pending,
      answers,
      currencyOn: (day) => currencies.get(day) ?? leagueCurrencies.get(day),
      // A day the types dispute stays disputed whatever another type's failed requests hold.
      mayYetSettle: (day) => partial || (anyPartial && !settledDays.has(day)),
      settleAgain: (histories) =>
        resettledCurrencies({
          league,
          pending,
          latestDay,
          divinePerExalted,
          answers,
          typeCurrencies: currencies,
          leagueCurrencies,
          histories,
          store,
        }),
    }));
}
