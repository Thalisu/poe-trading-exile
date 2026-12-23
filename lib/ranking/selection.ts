import { REALM_TYPES } from "@/lib/economy/realms";
import {
  volume,
  type ItemId,
  type LeagueName,
  type Realm,
  type Volume,
} from "@/lib/economy/types";
import { readAddress, type AddressParams } from "@/lib/ranking/address";
import type { RankingQuery, RankingSelection } from "@/lib/ranking/contract";
import { resolveLeagues } from "@/lib/ranking/league-selection";
import type { LeagueStore } from "@/lib/store/contract";

const VOLUME_FLOOR: Volume = volume(10);

/** The selected Leagues in the order the controls list them, the order of the "Rank by" tabs. */
export function checkedLeagues(
  selection: Pick<RankingSelection, "leagues">,
): readonly LeagueName[] {
  return [...selection.leagues.current, ...selection.leagues.ended]
    .filter((choice) => choice.checked)
    .map((choice) => choice.name);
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
  const resolved = resolveLeagues({ realm, reports, address });
  const query: RankingQuery = {
    realm,
    base: address.base,
    type: types.find((type) => type === address.type) ?? types[0],
    ...resolved.query,
    lowVolume: address.lowVolume,
    volumeFloor: VOLUME_FLOOR,
  };
  return {
    query,
    types,
    leagues: resolved.leagues,
    upToRange: resolved.upToRange,
    askedUpTo: resolved.askedUpTo,
    item: address.item as ItemId | undefined,
  };
}
