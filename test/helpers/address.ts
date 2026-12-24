import { selectionHref, type AddressParams } from "@/lib/ranking/address";
import { type RankingSelection, type Selection } from "@/lib/ranking/contract";
import { readSelection } from "@/lib/ranking/selection";
import { type SelectionChange } from "@/lib/ranking/selection-change";
import { type LeagueReader } from "@/lib/store/contract";

export function addressParams(href: string): AddressParams {
  const search = new URLSearchParams(href.slice(href.indexOf("?") + 1));
  const params: Record<string, string | readonly string[]> = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    params[key] = values.length === 1 ? values[0] : values;
  }
  return params;
}

export function othersAsSet(leagues: Selection): Selection {
  return leagues.kind === "none"
    ? leagues
    : { ...leagues, others: [...leagues.others].sort() };
}

export function reopen(
  reader: LeagueReader,
  selection: RankingSelection,
  change: SelectionChange,
): Promise<RankingSelection> {
  const href = selectionHref({ selection, change });
  const segment = new URL(href, "https://trading.example").pathname.slice(1);
  if (segment !== "poe1" && segment !== "poe2")
    throw new Error(`expected an Exchange page path, got ${href}`);
  return readSelection({ reader, realm: segment, params: addressParams(href) });
}
