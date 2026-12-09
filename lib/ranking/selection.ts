import { REALM_TYPES } from "@/lib/economy/realms";
import {
  leagueDay,
  volume,
  type ItemId,
  type LeagueName,
  type Realm,
  type Volume,
} from "@/lib/economy/types";
import { readAddress, type AddressParams } from "@/lib/ranking/address";
import type {
  LeagueChoice,
  RankingQuery,
  RankingSelection,
  Selection,
} from "@/lib/ranking/contract";
import { defaultLeagues, inListingOrder } from "@/lib/ranking/league-defaults";
import type { LeagueReport, LeagueStore } from "@/lib/store/contract";

const VOLUME_FLOOR: Volume = volume(10);

/** The selected Leagues in the order the controls list them, the order of the "Rank by" tabs. */
export function checkedLeagues(
  selection: RankingSelection,
): readonly LeagueName[] {
  return [...selection.leagues.current, ...selection.leagues.ended]
    .filter((choice) => choice.checked)
    .map((choice) => choice.name);
}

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

/** Resolves an address against the Realm's stored Leagues into the query to rank and the controls' options. */
export async function readSelection({
  reader,
  realm,
  params,
}: {
  reader: Pick<LeagueStore, "leagueReports">;
  realm: Realm;
  params: AddressParams;
}): Promise<RankingSelection> {
  const address = readAddress(params);
  const types = REALM_TYPES[realm];
  const reports = await reader.leagueReports({ realm });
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
  const query: RankingQuery = {
    realm,
    base: address.base,
    type: types.find((type) => type === address.type) ?? types[0],
    leagues,
    upTo: leagueDay(Math.min(Math.max(address.upTo, first), last)),
    lowVolume: address.lowVolume,
    volumeFloor: VOLUME_FLOOR,
  };
  const choicesOf = (
    standing: LeagueReport["standing"],
  ): readonly LeagueChoice[] =>
    inListingOrder(realm, reports)
      .filter((report) => report.standing === standing)
      .map(({ league }) => ({
        name: league.name,
        checked: isSelected(query.leagues, league.name),
      }));
  return {
    query,
    types,
    leagues: { current: choicesOf("current"), ended: choicesOf("ended") },
    upToRange: { first, last },
    askedUpTo: leagueDay(address.upTo),
    item: address.item as ItemId | undefined,
  };
}
