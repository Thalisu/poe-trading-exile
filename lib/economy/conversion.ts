import type {
  HistoryPoint,
  IsoDay,
  ItemId,
  Rate,
  StashPoint,
} from "@/lib/economy/types";

export type BaseCurrency = "divine" | "chaos" | "exalted";

/** Each Base currency as poe.ninja names the item. */
export const BASE_CURRENCY_ITEMS: { readonly [C in BaseCurrency]: ItemId } = {
  divine: "divine" as ItemId,
  chaos: "chaos" as ItemId,
  exalted: "exalted" as ItemId,
};

/** The Base currency's daily rate against the League's Pivot currency. */
export type BaseInPivot =
  | { readonly kind: "is-pivot" }
  | { readonly kind: "rates"; readonly points: readonly HistoryPoint[] };

/** An item's points against the Pivot currency, as Base currency rates: each divided by the Base currency's rate in the Pivot on the same day. A day without a same-day Base rate drops out. */
export function toBaseCurrency(args: {
  item: readonly HistoryPoint[];
  base: BaseInPivot;
}): readonly HistoryPoint[] {
  const { item, base } = args;
  if (base.kind === "is-pivot") return item;
  const baseRates = new Map(
    base.points.map((point) => [point.day, point.rate]),
  );
  return item.flatMap((point) => {
    const baseRate = baseRates.get(point.day);
    if (baseRate === undefined) return [];
    return [
      {
        day: point.day,
        rate: (point.rate / baseRate) as Rate,
        volume: point.volume,
      },
    ];
  });
}

/** What one of each currency is worth in the League's Pivot currency, day by day; the Pivot itself has no entry. */
export type PivotRates = {
  readonly pivot: ItemId;
  readonly daily: ReadonlyMap<ItemId, ReadonlyMap<IsoDay, Rate>>;
};

/** A Stash item's points in the Base currency, each through the Pivot currency at that day's rates. A point already in the Base currency keeps its rate and needs none. A day missing a rate it needs drops out; no other day's rate stands in. */
export function stashToBaseCurrency(args: {
  points: readonly (StashPoint & { readonly pair: ItemId })[];
  rates: PivotRates;
  base: ItemId;
}): readonly StashPoint[] {
  const { points, rates, base } = args;
  const inPivot = (currency: ItemId, day: IsoDay): number | undefined =>
    currency === rates.pivot ? 1 : rates.daily.get(currency)?.get(day);
  return points.flatMap(({ pair, day, rate, listings }) => {
    if (pair === base) return [{ day, rate, listings }];
    const pairRate = inPivot(pair, day);
    const baseRate = inPivot(base, day);
    if (pairRate === undefined || baseRate === undefined) return [];
    return [{ day, rate: ((rate * pairRate) / baseRate) as Rate, listings }];
  });
}
