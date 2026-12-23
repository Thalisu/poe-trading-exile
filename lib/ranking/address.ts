import { z } from "zod";
import { leagueDay, type LeagueDay, type Realm } from "@/lib/economy/types";
import {
  realmPagePath,
  samePageIn,
  type RealmPage,
  type RealmPageRef,
} from "@/lib/site/realm-pages";
import type { RankingSelection } from "@/lib/ranking/contract";
import {
  leaguesAfter,
  selectedNames,
  type SelectionChange,
  type StashSelectionChange,
} from "@/lib/ranking/selection-change";
import type { StashSelection } from "@/lib/ranking/stash-contract";

/** The Next.js searchParams shape; it stops at readAddress's parse. */
export type AddressParams = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

const DEFAULT_UP_TO: LeagueDay = leagueDay(3);

const FLOOR_KEYS = {
  exchange: "lowVolume",
  stash: "fewListings",
} as const;

type FloorKey = (typeof FLOOR_KEYS)[keyof typeof FLOOR_KEYS];

const firstOf = (value: unknown): unknown =>
  Array.isArray(value) ? value[0] : value;

const floorField = z.preprocess(
  firstOf,
  z.enum(["hidden", "shown"]).catch("hidden"),
);

const cardsShape = {
  base: z.preprocess(
    firstOf,
    z.enum(["divine", "chaos", "exalted"]).catch("divine"),
  ),
};

const rankingShape = {
  ...cardsShape,
  type: z.preprocess(firstOf, z.string().optional().catch(undefined)),
  upTo: z.preprocess(
    firstOf,
    z
      .string()
      .regex(/^[0-9]+$/)
      .transform(Number)
      .pipe(z.number().int().min(1))
      .catch(DEFAULT_UP_TO),
  ),
};

/** What each page selects by and a Realm switch pressed on it carries: a key only one page has goes in that page's shape. */
const PAGE_ADDRESSES = {
  exchange: z.object({ ...rankingShape, [FLOOR_KEYS.exchange]: floorField }),
  stash: z.object({ ...rankingShape, [FLOOR_KEYS.stash]: floorField }),
  cards: z.object(cardsShape),
} satisfies Record<RealmPage, z.ZodObject>;

const addressSchema = z.object({
  ...PAGE_ADDRESSES.exchange.shape,
  ...PAGE_ADDRESSES.stash.shape,
  league: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .catch(undefined),
  rankBy: z.preprocess(firstOf, z.string().optional().catch(undefined)),
  item: z.preprocess(firstOf, z.string().min(1).optional().catch(undefined)),
});

/** Parses an address into its fields (the Realm is not among them: it comes from the route), falling back to the default for each one missing or malformed; Leagues stay unresolved names. */
export function readAddress(params: AddressParams) {
  return addressSchema.parse(params);
}

function selectionSearch({
  base,
  type,
  names,
  rankBy,
  upTo,
  filter,
  item,
}: {
  base: string;
  type: string;
  names: readonly string[];
  rankBy: string | undefined;
  upTo: LeagueDay;
  filter: readonly [key: FloorKey, value: "hidden" | "shown"];
  item: string | undefined;
}): URLSearchParams {
  const search = new URLSearchParams({ base, type });
  if (names.length === 0) search.append("league", "");
  for (const name of names) search.append("league", name);
  if (rankBy !== undefined) search.set("rankBy", rankBy);
  search.set("upTo", String(upTo));
  search.set(...filter);
  if (item !== undefined) search.set("item", item);
  return search;
}

/**
 * The address of the selection after one change, under the Exchange page of selection.query.realm and never writing a realm
 * parameter. readSelection on it, with the store unchanged, reopens that selection.
 * A Realm switch is written by realmSwitchHref, which omits the Leagues, "Rank by" and the open item. Every other change keeps
 * the open item, which stays open while it is a visible row.
 */
export function selectionHref({
  selection,
  change,
}: {
  selection: RankingSelection;
  change: SelectionChange;
}): string {
  const { query } = selection;
  const { realm } = query;
  let { base, type, lowVolume } = query;
  let upTo: LeagueDay = selection.askedUpTo;
  let names = selectedNames(query);
  let rankBy = query.leagues.kind === "some" ? query.leagues.rankBy : undefined;
  let item = selection.item;
  switch (change.kind) {
    case "realm":
      return realmSwitchHref({
        from: { realm, page: "exchange" },
        to: change.realm,
        address: { base, type, upTo, lowVolume },
      });
    case "base":
      base = change.base;
      break;
    case "type":
      type = change.type;
      break;
    case "up-to":
      upTo = change.day;
      break;
    case "low-volume":
      lowVolume = change.lowVolume;
      break;
    case "check":
    case "uncheck":
    case "rank-by":
      ({ names, rankBy } = leaguesAfter(selection, change));
      break;
    case "open":
      item = change.item;
      break;
    case "close":
      item = undefined;
      break;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
  const search = selectionSearch({
    base,
    type,
    names,
    rankBy,
    upTo,
    filter: [FLOOR_KEYS.exchange, lowVolume],
    item,
  });
  return `${realmPagePath({ realm, page: "exchange" })}?${search}`;
}

/** The address of a Stash selection after one change; readStashSelection on it, with the store unchanged, reopens that selection. */
export function stashHref({
  selection,
  change,
}: {
  selection: StashSelection;
  change: StashSelectionChange;
}): string {
  const { query } = selection;
  const { realm } = query;
  let { base, type, fewListings } = query;
  let upTo: LeagueDay = selection.askedUpTo;
  let names = selectedNames(query);
  let rankBy = query.leagues.kind === "some" ? query.leagues.rankBy : undefined;
  let item = selection.item;
  switch (change.kind) {
    case "base":
      base = change.base;
      break;
    case "type":
      type = change.type;
      break;
    case "up-to":
      upTo = change.day;
      break;
    case "few-listings":
      fewListings = change.fewListings;
      break;
    case "check":
    case "uncheck":
    case "rank-by":
      ({ names, rankBy } = leaguesAfter(selection, change));
      break;
    case "open":
      item = change.item;
      break;
    case "close":
      item = undefined;
      break;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
  const search = selectionSearch({
    base,
    type,
    names,
    rankBy,
    upTo,
    filter: [FLOOR_KEYS.stash, fewListings],
    item,
  });
  return `${realmPagePath({ realm, page: "stash" })}?${search}`;
}

type Address = ReturnType<typeof readAddress>;

type PageKey = {
  [P in RealmPage]: keyof z.infer<(typeof PAGE_ADDRESSES)[P]>;
}[RealmPage];

/** The parts of an address a Realm switch carries over, as readAddress parsed them; everything else reads as the other Realm's default. */
export type CarriedAddress = Pick<Address, keyof typeof rankingShape> &
  Partial<Pick<Address, PageKey>>;

const CARRIED_FROM: {
  readonly [P in RealmPage]: readonly (keyof CarriedAddress)[];
} = {
  exchange: PAGE_ADDRESSES.exchange.keyof().options,
  stash: PAGE_ADDRESSES.stash.keyof().options,
  cards: PAGE_ADDRESSES.cards.keyof().options,
};

/**
 * The address of the Realm switch from one page to Realm `to`: the same page there (its Exchange page when `to` lacks it),
 * carrying only what the page pressed from selects by: the Base currency, the asked type, the asked "Up to day" and its
 * own floor setting (low-volume from Exchange, few listings from Stash), the Base currency alone from Cards, whatever other
 * keys its address holds.
 * Never a realm parameter. Leagues, "Rank by" and the open item are omitted so they read as `to`'s defaults; the
 * destination's reader resolves the type and bounds "Up to day".
 */
export function realmSwitchHref({
  from,
  to,
  address,
}: {
  from: RealmPageRef;
  to: Realm;
  address: CarriedAddress;
}): string {
  const search = new URLSearchParams();
  for (const key of CARRIED_FROM[from.page]) {
    const value = address[key];
    if (value !== undefined) search.set(key, String(value));
  }
  return `${realmPagePath(samePageIn({ realm: to, page: from.page }))}?${search}`;
}
