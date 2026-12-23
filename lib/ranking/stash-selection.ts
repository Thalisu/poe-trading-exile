import { STASH_TYPES } from "@/lib/economy/realms";
import {
  averageListings,
  type AverageListings,
  type Realm,
  type StashItemId,
} from "@/lib/economy/types";
import { readAddress, type AddressParams } from "@/lib/ranking/address";
import { resolveLeagues } from "@/lib/ranking/league-selection";
import type { StashSelection } from "@/lib/ranking/stash-contract";
import type { LeagueStore } from "@/lib/store/contract";

const LISTING_FLOOR: AverageListings = averageListings(10);

// The address's `item` is shared with the Exchange page, whose ids are words.
function parseStashItemId(value: string | undefined): StashItemId | undefined {
  return value !== undefined && /^[0-9]+$/.test(value)
    ? (value as StashItemId)
    : undefined;
}

/** Resolves an address against the Realm's stored Leagues into the Stash query to rank and the controls' options. */
export async function readStashSelection({
  reader,
  realm,
  params,
}: {
  reader: Pick<LeagueStore, "leagueReports">;
  realm: Realm;
  params: AddressParams;
}): Promise<StashSelection> {
  const address = readAddress(params);
  const types = STASH_TYPES[realm];
  const reports = await reader.leagueReports({ realm });
  const resolved = resolveLeagues({ realm, reports, address });
  return {
    query: {
      realm,
      base: address.base,
      type: types.find((type) => type === address.type) ?? types[0],
      ...resolved.query,
      fewListings: address.fewListings,
      listingFloor: LISTING_FLOOR,
    },
    types,
    leagues: resolved.leagues,
    upToRange: resolved.upToRange,
    askedUpTo: resolved.askedUpTo,
    item: parseStashItemId(address.item),
  };
}
