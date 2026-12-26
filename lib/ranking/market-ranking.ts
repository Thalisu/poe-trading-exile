import type { LeagueName } from "@/lib/economy/types";
import type {
  Market,
  RankChip,
  RankedRowOf,
  RankingAnswerOf,
} from "@/lib/ranking/contract";
import {
  type LeagueTables,
  rankLeague,
  reachOfInputs,
} from "@/lib/ranking/league-tables";
import type { MarketReading } from "@/lib/ranking/market";

/** Ranks the "Rank by" League's items by Change over the Window, with a rank chip per other selected League. */
export function rankMarket<M extends Market>(
  reading: MarketReading<M>,
): RankingAnswerOf<M> {
  const { leagues, upTo } = reading;
  switch (leagues.kind) {
    case "none":
      return { kind: "nothing-selected" };
    case "some": {
      const { rankBy, others } = leagues;
      const noneSynced = {
        kind: "none-synced",
        league: rankBy.league,
        type: reading.type,
      } as const;
      if (rankBy.read.kind === "unstarted") return noneSynced;
      if (rankBy.read.kind === "base-unsynced") {
        return {
          kind: "base-unsynced",
          league: rankBy.league,
          base: reading.base,
        };
      }
      const tables = rankLeague(rankBy.read, reading);
      if (tables === null) return noneSynced;
      const otherTables = others.map(({ league, read }) => {
        let other: OtherTables<M>;
        if (read.kind === "read") {
          const tables = rankLeague(read, reading);
          other =
            tables === null
              ? { kind: "no-tables" }
              : { kind: "tables", tables };
        } else {
          other =
            read.kind === "base-unsynced"
              ? { kind: "base-unsynced" }
              : { kind: "no-tables" };
        }
        return { league, other };
      });
      const withChips = (rows: readonly RankedRowOf<M>[]): RankedRowOf<M>[] =>
        rows.map((row) => ({
          ...row,
          chips: otherTables.map(({ league, other }) =>
            chipFor(league, other, row.item.itemId),
          ),
        }));
      return {
        kind: "ranked",
        leagues: [
          { league: rankBy.league, reach: reachOfInputs(rankBy.read, upTo) },
          ...others.map(({ league, read }) => ({
            league,
            reach: reachOfInputs(read, upTo),
          })),
        ],
        risers: withChips(tables.risers),
        fallers: withChips(tables.fallers),
      };
    }
  }
}

type OtherTables<M extends Market> =
  | { readonly kind: "no-tables" }
  | { readonly kind: "base-unsynced" }
  | { readonly kind: "tables"; readonly tables: LeagueTables<M> };

function chipFor<M extends Market>(
  league: LeagueName,
  other: OtherTables<M>,
  itemId: string,
): RankChip {
  if (other.kind === "base-unsynced") return { kind: "base-unsynced", league };
  if (other.kind === "tables") {
    const standing = other.tables.standings.get(itemId);
    if (standing !== undefined) return { ...standing, league };
  }
  return { kind: "not-traded", league };
}
