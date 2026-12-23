import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType, StashType } from "@/lib/economy/realms";
import type {
  ItemId,
  LeagueDay,
  LeagueName,
  Realm,
  StashItemId,
} from "@/lib/economy/types";
import type {
  LeagueChoice,
  RankingQuery,
  RankingSelection,
  Selection,
} from "@/lib/ranking/contract";
import type { StashQuery } from "@/lib/ranking/stash-contract";

/** One change to a selection, written into the address by selectionHref. */
export type SelectionChange =
  | { readonly kind: "realm"; readonly realm: Realm }
  | { readonly kind: "base"; readonly base: BaseCurrency }
  | { readonly kind: "type"; readonly type: EconomyType }
  | { readonly kind: "check"; readonly league: LeagueName }
  | { readonly kind: "uncheck"; readonly league: LeagueName }
  | { readonly kind: "up-to"; readonly day: LeagueDay }
  | { readonly kind: "rank-by"; readonly league: LeagueName }
  | {
      readonly kind: "low-volume";
      readonly lowVolume: RankingQuery["lowVolume"];
    }
  | { readonly kind: "open"; readonly item: ItemId }
  | { readonly kind: "close" };

/** One change to a Stash selection, written into the address by stashHref. */
export type StashSelectionChange =
  | Extract<
      SelectionChange,
      { kind: "base" | "check" | "uncheck" | "up-to" | "rank-by" | "close" }
    >
  | { readonly kind: "type"; readonly type: StashType }
  | {
      readonly kind: "few-listings";
      readonly fewListings: StashQuery["fewListings"];
    }
  | { readonly kind: "open"; readonly item: StashItemId };

export type LeagueChange = Extract<
  SelectionChange,
  { kind: "check" | "uncheck" | "rank-by" }
>;

/** What a League change needs of a selection, on either page. */
type LeagueSelection = Pick<RankingSelection, "leagues"> & {
  readonly query: Pick<RankingQuery, "leagues">;
};

/** The query's selected Leagues, "Rank by" first. */
export function selectedNames(
  query: LeagueSelection["query"],
): readonly LeagueName[] {
  return query.leagues.kind === "some"
    ? [query.leagues.rankBy, ...query.leagues.others]
    : [];
}

/** The selected Leagues and "Rank by" after one League change; unchecking "Rank by" hands it to the next checked League in listing order. */
export function leaguesAfter(
  selection: LeagueSelection,
  change: LeagueChange,
): {
  readonly names: readonly LeagueName[];
  readonly rankBy: LeagueName | undefined;
} {
  const current = selectedNames(selection.query);
  const rankBy =
    selection.query.leagues.kind === "some"
      ? selection.query.leagues.rankBy
      : undefined;
  switch (change.kind) {
    case "check":
      return {
        names: current.includes(change.league)
          ? current
          : [...current, change.league],
        rankBy: rankBy ?? change.league,
      };
    case "uncheck": {
      const names = current.filter((name) => name !== change.league);
      if (rankBy !== change.league) return { names, rankBy };
      const next = [
        ...selection.leagues.current,
        ...selection.leagues.ended,
      ].find(({ name }) => names.includes(name));
      return { names, rankBy: next?.name };
    }
    case "rank-by":
      return {
        names: [
          change.league,
          ...current.filter((name) => name !== change.league),
        ],
        rankBy: change.league,
      };
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
}

/**
 * The selection after checking, unchecking or ranking by one League, as the address selectionHref writes for that change reopens it.
 * The controls show it while that address loads, so a second change made meanwhile builds on the first.
 */
export function applyLeagueChange<S extends LeagueSelection>({
  selection,
  change,
}: {
  selection: S;
  change: LeagueChange;
}): S {
  const { names, rankBy } = leaguesAfter(selection, change);
  const leagues: Selection =
    rankBy === undefined
      ? { kind: "none" }
      : {
          kind: "some",
          rankBy,
          others: names.filter((name) => name !== rankBy),
        };
  const mark = (choices: readonly LeagueChoice[]) =>
    choices.map((choice) => ({
      ...choice,
      checked: names.includes(choice.name),
    }));
  return {
    ...selection,
    query: { ...selection.query, leagues },
    leagues: {
      current: mark(selection.leagues.current),
      ended: mark(selection.leagues.ended),
    },
  };
}
