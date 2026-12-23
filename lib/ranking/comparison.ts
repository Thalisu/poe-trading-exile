import { type ItemId, type Rate, leagueDay } from "@/lib/economy/types";
import type {
  ComparedPoint,
  ComparisonAnswer,
  ExchangeMarket,
  Index,
  ItemStart,
  LeagueFacts,
  LeagueComparison,
  RankedItem,
  RankingQuery,
  Standing,
  Table,
} from "@/lib/ranking/contract";
import { readExchange } from "@/lib/ranking/exchange-market";
import {
  leagueDayOf,
  rankLeague,
  reachOf,
  unrankedRow,
} from "@/lib/ranking/league-tables";
import type { LeagueRead, MarketReading } from "@/lib/ranking/market";
import type { LeagueStore } from "@/lib/store/contract";

/** Compares one item of the ranked type across every selected League over the query's Window, reading the store only. */
export async function readComparison(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
  item: ItemId;
}): Promise<ComparisonAnswer> {
  const { query, item } = args;
  const reading = await readExchange(args);
  const { leagues } = reading;
  switch (leagues.kind) {
    case "none":
      return { kind: "nothing-selected" };
    case "some": {
      const { rankBy, others } = leagues;
      if (rankBy.read.kind === "base-unsynced") {
        return {
          kind: "base-unsynced",
          league: rankBy.league,
          base: query.base,
        };
      }
      const first = compareLeague(rankBy, item, reading);
      const rest = others.map((other) => compareLeague(other, item, reading));
      const all = [first, ...rest];
      const held = all.find((entry) => entry.held !== undefined)?.held;
      if (held === undefined)
        throw new Error(`Item ${item} has no data in any selected League`);
      const comparisons: [LeagueComparison, ...LeagueComparison[]] = [
        first.comparison,
        ...rest.map(({ comparison }) => comparison),
      ];
      const rankByTable = rankedTable(first.comparison);
      if (rankByTable === undefined)
        return { kind: "not-ranked", league: first.comparison.league };
      return {
        kind: "compared",
        item: { itemId: item, name: held.name, image: held.image },
        leagues: comparisons,
        verdict:
          others.length === 0
            ? { kind: "only", league: rankBy.league }
            : {
                kind: "agreement",
                direction: rankByTable === "risers" ? "rose" : "fell",
                agreeing: comparisons.filter(
                  (comparison) => rankedTable(comparison) === rankByTable,
                ).length,
                of: comparisons.length,
              },
      };
    }
  }
}

function rankedTable(comparison: LeagueComparison): Table | undefined {
  if (comparison.kind !== "traded") return undefined;
  const { standing } = comparison.facts;
  return standing.kind === "ranked" ? standing.table : undefined;
}

function compareLeague(
  { league, read }: LeagueRead<ExchangeMarket>,
  item: ItemId,
  reading: MarketReading<ExchangeMarket>,
): {
  held: Pick<RankedItem, "name" | "image"> | undefined;
  comparison: LeagueComparison;
} {
  if (read.kind === "unstarted")
    return { held: undefined, comparison: { kind: "not-started", league } };
  if (read.kind === "base-unsynced")
    return { held: undefined, comparison: { kind: "base-unsynced", league } };
  const reach = reachOf(leagueDayOf(read.dayZero, read.lastDay), reading.upTo);
  const history = read.items.find(
    (candidate) => candidate.item.itemId === item,
  );
  const points = history?.points ?? [];
  const rateByDay = new Map(
    points.map((point) => [leagueDayOf(read.dayZero, point.day), point.rate]),
  );
  const firstPoint = points[0];
  if (history === undefined || firstPoint === undefined) {
    return {
      held: undefined,
      comparison: {
        kind: "not-traded",
        league,
        dayZero: read.dayZero,
        reach,
      },
    };
  }
  const anchor = firstPoint.rate;
  const firstDay = leagueDayOf(read.dayZero, firstPoint.day);
  const start: ItemStart =
    firstDay > 0 ? { kind: "late", first: firstDay } : { kind: "day-zero" };
  const lastShown = reach.kind === "capped" ? reach.last : reading.upTo;
  const series = Array.from(
    { length: lastShown + 1 },
    (_, offset): ComparedPoint => {
      const day = leagueDay(offset);
      const rate: Rate | undefined = rateByDay.get(day);
      return rate === undefined
        ? { kind: "no-data", day }
        : { kind: "rate", day, rate, index: ((rate / anchor) * 100) as Index };
    },
  );
  const lastPoint = points[points.length - 1] ?? firstPoint;
  const { change, volume } = unrankedRow<ExchangeMarket>(
    read.dayZero,
    history,
    reading.measure,
  );
  const tables = rankLeague(read, reading);
  const standing: Standing = tables?.standings.get(item) ?? {
    kind: "under-floor",
  };
  const facts: LeagueFacts = {
    first: { day: firstDay, rate: firstPoint.rate },
    last: {
      day: leagueDayOf(read.dayZero, lastPoint.day),
      rate: lastPoint.rate,
    },
    change,
    standing,
    volume,
  };
  return {
    held: { name: history.item.name, image: history.item.image },
    comparison: {
      kind: "traded",
      league,
      dayZero: read.dayZero,
      series,
      start,
      reach,
      facts,
    },
  };
}
