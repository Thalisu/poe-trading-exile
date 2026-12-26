import { leagueDay, type LeagueName, type Realm } from "@/lib/economy/types";
import type { readAddress } from "@/lib/ranking/address";
import type {
  LeagueChoice,
  RankingQuery,
  RankingSelection,
  Selection,
} from "@/lib/ranking/contract";
import { defaultLeagues, inListingOrder } from "@/lib/ranking/league-defaults";
import type { LeagueReport } from "@/lib/store/contract";

function isSelected(selection: Selection, name: LeagueName): boolean {
  return (
    selection.kind === "some" &&
    (selection.rankBy === name || selection.others.includes(name))
  );
}

function readLeagues({
  league,
  rankBy,
  realm,
  reports,
}: {
  league: string | string[] | undefined;
  rankBy: string | undefined;
  realm: Realm;
  reports: readonly LeagueReport[];
}): Selection {
  if (league === undefined) return defaultLeagues({ realm, reports });
  const given = typeof league === "string" ? [league] : league;
  const kept: LeagueName[] = [];
  for (const name of given) {
    const held = reports.find((report) => report.league.name === name);
    if (held !== undefined && !kept.includes(held.league.name))
      kept.push(held.league.name);
  }
  const first = kept[0];
  if (first === undefined) return { kind: "none" };
  const ranked = kept.find((name) => name === rankBy) ?? first;
  return {
    kind: "some",
    rankBy: ranked,
    others: kept.filter((name) => name !== ranked),
  };
}

/** The address's Leagues and Window resolved against the Realm's stored Leagues, the same on every ranking page. */
export function resolveLeagues({
  realm,
  reports,
  address,
}: {
  realm: Realm;
  reports: readonly LeagueReport[];
  address: Pick<ReturnType<typeof readAddress>, "league" | "rankBy" | "upTo">;
}): Pick<RankingSelection, "leagues" | "upToRange" | "askedUpTo"> & {
  readonly query: Pick<RankingQuery, "leagues" | "upTo">;
} {
  const leagues = readLeagues({
    league: address.league,
    rankBy: address.rankBy,
    realm,
    reports,
  });
  const selectedNames =
    leagues.kind === "some" ? [leagues.rankBy, ...leagues.others] : [];
  const longest = Math.max(
    1,
    ...reports
      .filter(({ league }) => selectedNames.includes(league.name))
      .map(({ lastLeagueDay }) => lastLeagueDay),
  );
  const first = leagueDay(1);
  const last =
    leagues.kind === "some" ? leagueDay(longest) : leagueDay(address.upTo);
  const choicesOf = (
    standing: LeagueReport["standing"],
  ): readonly LeagueChoice[] =>
    inListingOrder(realm, reports)
      .filter((report) => report.standing === standing)
      .map(({ league }) => ({
        name: league.name,
        checked: isSelected(leagues, league.name),
      }));
  return {
    query: {
      leagues,
      upTo: leagueDay(Math.min(Math.max(address.upTo, first), last)),
    },
    leagues: { current: choicesOf("current"), ended: choicesOf("ended") },
    upToRange: { first, last },
    askedUpTo: leagueDay(address.upTo),
  };
}
