import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import type { IsoDay, ItemId, Rate, StashPoint } from "@/lib/economy/types";

const MIN_AGREEING_ITEMS = 2;

type SettledDay = {
  readonly day: IsoDay;
  /** Each item's value that day, in divine, by its position among the histories. */
  readonly inDivine: ReadonlyMap<number, number>;
};

/**
 * The currency each day of one PoE 2 stash type's histories is priced in. poe.ninja serves earlier days in
 * exalted or divine with nothing to mark the change (read off its live API on 2026-12-23), so each day is
 * compared with a later settled one: how the items moved together between the two tells which currency the
 * earlier day is in. A day of `known` keeps its currency. The newest day takes `pricedIn` only when it is later
 * than every known day; a null `pricedIn` leaves it unsettled. A day that cannot be settled is absent.
 */
export function settleStashCurrencies(args: {
  histories: readonly (readonly StashPoint[])[];
  pricedIn: ItemId | null;
  known: ReadonlyMap<IsoDay, ItemId>;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
}): ReadonlyMap<IsoDay, ItemId> {
  const { pricedIn, known, divinePerExalted } = args;
  const days = ratesByDay(args.histories);
  const newestFirst = [...days].sort(([a], [b]) => b.localeCompare(a));
  const currencies = new Map(known);
  // Oldest first, so the nearest later day is found from the end.
  const settled: SettledDay[] = [];

  const settle = (
    day: IsoDay,
    currency: ItemId,
    rates: ReadonlyMap<number, number>,
  ): void => {
    currencies.set(day, currency);
    const factor =
      currency === BASE_CURRENCY_ITEMS.divine
        ? 1
        : currency === BASE_CURRENCY_ITEMS.exalted
          ? divinePerExalted.get(day)
          : undefined;
    if (factor === undefined) return;
    settled.push({
      day,
      inDivine: new Map(
        [...rates].map(([item, rate]) => [item, rate * factor]),
      ),
    });
  };

  for (const [index, [day, rates]] of newestFirst.entries()) {
    const knownCurrency = known.get(day);
    if (knownCurrency !== undefined) {
      settle(day, knownCurrency, rates);
      continue;
    }
    if (
      index === 0 &&
      pricedIn !== null &&
      [...known.keys()].every((settledDay) => settledDay < day)
    ) {
      settle(day, pricedIn, rates);
      continue;
    }
    const exaltedRate = divinePerExalted.get(day);
    if (exaltedRate === undefined) continue;
    const shifts = shiftsFromNearest(settled, rates);
    if (shifts === null) continue;
    const currency = votedCurrency(shifts, Math.log(exaltedRate));
    if (currency !== null) settle(day, currency, rates);
  }
  return currencies;
}

/** The days settled by at least one of `types` in the same currency by every one that settled them. */
export function agreedCurrencies(
  types: readonly ReadonlyMap<IsoDay, ItemId>[],
): ReadonlyMap<IsoDay, ItemId> {
  const agreed = new Map<IsoDay, ItemId>();
  const disputed = new Set<IsoDay>();
  for (const [day, currency] of types.flatMap((currencies) => [
    ...currencies,
  ])) {
    if ((agreed.get(day) ?? currency) !== currency) disputed.add(day);
    agreed.set(day, currency);
  }
  for (const day of disputed) agreed.delete(day);
  return agreed;
}

function ratesByDay(
  histories: readonly (readonly StashPoint[])[],
): ReadonlyMap<IsoDay, ReadonlyMap<number, number>> {
  const days = new Map<IsoDay, Map<number, number>>();
  histories.forEach((points, item) => {
    for (const { day, rate } of points) {
      const rates = days.get(day) ?? new Map<number, number>();
      days.set(day, rates.set(item, rate));
    }
  });
  return days;
}

/** The log shift of each item shared with the nearest settled day that has enough of them; null when none has. */
function shiftsFromNearest(
  settled: readonly SettledDay[],
  rates: ReadonlyMap<number, number>,
): readonly number[] | null {
  for (let index = settled.length - 1; index >= 0; index -= 1) {
    const { inDivine } = settled[index];
    const shifts = [...rates].flatMap(([item, rate]) => {
      const later = inDivine.get(item);
      return later === undefined ? [] : [Math.log(later / rate)];
    });
    if (shifts.length >= MIN_AGREEING_ITEMS) return shifts;
  }
  return null;
}

function votedCurrency(
  shifts: readonly number[],
  exaltedShift: number,
): ItemId | null {
  const tolerance = Math.abs(exaltedShift) / 3;
  const candidates = [
    { currency: BASE_CURRENCY_ITEMS.divine, predicted: 0 },
    { currency: BASE_CURRENCY_ITEMS.exalted, predicted: exaltedShift },
  ];
  const winner = candidates.find(({ predicted }) => {
    const votes = shifts.filter(
      (shift) => Math.abs(shift - predicted) <= tolerance,
    ).length;
    return votes >= MIN_AGREEING_ITEMS && votes > shifts.length / 2;
  });
  return winner?.currency ?? null;
}
