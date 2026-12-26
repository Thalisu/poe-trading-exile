import { type IsoDay, type LeagueDay, leagueDay } from "@/lib/economy/types";
import type {
  Change,
  Market,
  Rank,
  RankedRowOf,
  Reach,
  SeriesPoint,
  Standing,
} from "@/lib/ranking/contract";
import type {
  MarketHistory,
  MarketMeasure,
  MarketRead,
  MarketReading,
} from "@/lib/ranking/market";

const MS_PER_DAY = 86_400_000;

export function leagueDayOf(dayZero: IsoDay, day: IsoDay): LeagueDay {
  return leagueDay(
    Math.round((Date.parse(day) - Date.parse(dayZero)) / MS_PER_DAY),
  );
}

export function reachOfInputs<M extends Market>(
  read: MarketRead<M>,
  of: LeagueDay,
): Reach {
  switch (read.kind) {
    case "unstarted":
    case "base-unsynced":
      return { kind: read.kind };
    case "read":
      return reachOf(leagueDayOf(read.dayZero, read.lastDay), of);
  }
}

export function reachOf(
  last: LeagueDay,
  of: LeagueDay,
): Exclude<Reach, { readonly kind: "unstarted" }> {
  return last < of ? { kind: "capped", last, of } : { kind: "full" };
}

export type LeagueTables<M extends Market> = {
  readonly risers: readonly RankedRowOf<M>[];
  readonly fallers: readonly RankedRowOf<M>[];
  /** Where each item with data in the Window stands, by item id; `under-floor` for one left out of both tables. */
  readonly standings: ReadonlyMap<string, Standing>;
};

/** Ranks one League's read into risers and fallers; null when no item has a point. */
export function rankLeague<M extends Market>(
  read: Extract<MarketRead<M>, { kind: "read" }>,
  { measure, underFloor }: Pick<MarketReading<M>, "measure" | "underFloor">,
): LeagueTables<M> | null {
  const held = read.items.filter(({ points }) => points.length > 0);
  if (held.length === 0) return null;
  const all = held.map((history) =>
    unrankedRow(read.dayZero, history, measure),
  );
  const isKept = (row: RankedRowOf<M>) =>
    underFloor === "shown" || row.mark.kind === "normal";
  const byChange = all.filter(isKept).toSorted((a, b) => b.change - a.change);
  const risers = ranked(byChange.filter((row) => row.change >= 0));
  const fallers = ranked(byChange.filter((row) => row.change < 0).reverse());
  const standings = new Map<string, Standing>(
    all.map((row) => [row.item.itemId, { kind: "under-floor" }]),
  );
  for (const [table, rows] of [
    ["risers", risers],
    ["fallers", fallers],
  ] as const) {
    for (const { item, rank, mark } of rows) {
      standings.set(item.itemId, { kind: "ranked", rank, table, mark });
    }
  }
  return { risers, fallers, standings };
}

function seriesFromDayZero<M extends Market>(
  dayZero: IsoDay,
  points: MarketHistory<M>["points"],
): SeriesPoint[] {
  const rateByDay = new Map(
    points.map((point) => [leagueDayOf(dayZero, point.day), point.rate]),
  );
  const lastDay = Math.max(...rateByDay.keys());
  return Array.from({ length: lastDay + 1 }, (_, index) => {
    const day = leagueDay(index);
    const rate = rateByDay.get(day);
    return rate === undefined
      ? { kind: "no-data", day }
      : { kind: "rate", day, rate };
  });
}

export function averageAmount<M extends Market>(
  points: MarketHistory<M>["points"],
): number {
  return points.reduce((sum, point) => sum + point.amount, 0) / points.length;
}

export function unrankedRow<M extends Market>(
  dayZero: IsoDay,
  { item, points }: MarketHistory<M>,
  measure: MarketMeasure<M>,
): RankedRowOf<M> {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined)
    throw new RangeError(`Item ${item.itemId} has no points`);
  const firstDay = leagueDayOf(dayZero, first.day);
  const average = averageAmount<M>(points);
  return {
    ...measure.row({ average }),
    item,
    rank: 0 as Rank,
    change: (last.rate / first.rate - 1) as Change,
    series: seriesFromDayZero(dayZero, points),
    start:
      firstDay === 0 ? { kind: "day-zero" } : { kind: "late", first: firstDay },
    mark: average < measure.floor ? { kind: "low" } : { kind: "normal" },
    chips: [],
  };
}

function ranked<M extends Market>(
  rows: readonly RankedRowOf<M>[],
): RankedRowOf<M>[] {
  return rows.map((row, index) => ({ ...row, rank: (index + 1) as Rank }));
}
