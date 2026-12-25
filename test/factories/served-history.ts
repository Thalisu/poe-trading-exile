import type { TypeEconomy } from "@/test/factories/poe-ninja";
import type { StashTypeEconomy } from "@/test/factories/stash";
import type { StoredHistoryRow } from "@/test/helpers/stored-rows";
import type { StoredStashHistoryRow } from "@/test/helpers/stash-history";

/**
 * The history rows a sync of `economies` should store for `types`: one per item, pair and day poe.ninja serves,
 * core items included, the last point of a day kept when a pair serves the same day twice.
 */
export function servedHistory(
  economies: Record<string, TypeEconomy>,
  types: readonly string[],
): StoredHistoryRow[] {
  const rows = new Map<string, StoredHistoryRow>();
  for (const type of types) {
    const { overview, details } = economies[type];
    for (const item of [...overview.items, ...overview.core.items]) {
      for (const pair of details[item.detailsId].pairs) {
        for (const point of pair.history) {
          const day = point.timestamp.slice(0, 10);
          rows.set(`${item.id}|${pair.id}|${day}`, {
            itemId: item.id,
            pair: pair.id,
            day,
            rate: point.rate,
            volume: point.volumePrimaryValue,
          });
        }
      }
    }
  }
  return [...rows.values()];
}

/**
 * The stash history rows a sync of `stash`, one League's stash economy by type, should store: one per item and day
 * poe.ninja serves, against `pair` (or the one it gives for a type and day), each entry's `daysAgo` counted back from
 * the day `countedFrom`.
 */
export function servedStashHistory(
  stash: Record<string, StashTypeEconomy>,
  {
    pair,
    countedFrom,
  }: {
    pair: string | ((type: string, day: string) => string);
    countedFrom: string;
  },
): StoredStashHistoryRow[] {
  return Object.entries(stash).flatMap(([type, { histories }]) =>
    Object.entries(histories ?? {}).flatMap(([itemId, entries]) =>
      entries.map(({ daysAgo, value, count }) => {
        const day = new Date(Date.parse(countedFrom) - daysAgo * 86_400_000)
          .toISOString()
          .slice(0, 10);
        return {
          type,
          itemId,
          pair: typeof pair === "string" ? pair : pair(type, day),
          day,
          rate: value,
          listings: count,
        };
      }),
    ),
  );
}

type HistoryKey = Pick<StoredHistoryRow, "itemId" | "pair" | "day">;

/** Orders history rows by item, pair and day, so stored and served rows compare regardless of read order. */
export function byHistoryKey(a: HistoryKey, b: HistoryKey): number {
  return `${a.itemId}|${a.pair}|${a.day}`.localeCompare(
    `${b.itemId}|${b.pair}|${b.day}`,
  );
}
