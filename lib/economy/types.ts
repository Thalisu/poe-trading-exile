import { z } from "zod";

export type Brand<T, B extends string> = T & { readonly __brand: B };

export const realmSchema = z.enum(["poe1", "poe2"]);

export type Realm = z.infer<typeof realmSchema>;

export type LeagueName = Brand<string, "LeagueName">;

export type LeagueRef = { readonly realm: Realm; readonly name: LeagueName };

export type LeagueStanding = "current" | "ended";

export type ListedLeague = {
  readonly name: LeagueName;
  readonly standing: LeagueStanding;
};

export type ItemId = Brand<string, "ItemId">;

export type DetailsId = Brand<string, "DetailsId">;

/**
 * An item image as poe.ninja's overview lists it: either a path relative to the PoE CDN (web.poecdn.com), starting with
 * one "/" and naming no other host, or an absolute https URL on poe.ninja's asset host (assets.poe.ninja).
 */
export type ImagePath = Brand<string, "ImagePath">;

export type IsoDay = Brand<string, "IsoDay">;

export type Rate = Brand<number, "Rate">;

export type Volume = Brand<number, "Volume">;

export type CorePair = { readonly primary: ItemId; readonly secondary: ItemId };

/** The League's Core pair and Day 0 as far as known: "unread" means no overview is recorded yet. */
export type LeagueStart =
  | { readonly kind: "unread" }
  | { readonly kind: "awaiting-day-zero"; readonly corePair: CorePair }
  | {
      readonly kind: "known";
      readonly corePair: CorePair;
      readonly dayZero: IsoDay;
    };

export type OverviewItem = {
  readonly itemId: ItemId;
  readonly detailsId: DetailsId;
  readonly name: string;
  /** Null when poe.ninja's overview lists the item without an image. */
  readonly image: ImagePath | null;
};

/** The id poe.ninja asks one Stash item's history by; not an ItemId. */
export type StashItemId = Brand<string, "StashItemId">;

/** What sets one price apart from another of the same name, as one label, e.g. "6 links". */
export type StashVariant = Brand<string, "StashVariant">;

export type StashItem = {
  readonly itemId: StashItemId;
  readonly name: string;
  /** Null when poe.ninja prices the item as one. */
  readonly variant: StashVariant | null;
  /** Null when poe.ninja's overview lists the item without an image. */
  readonly image: ImagePath | null;
};

export type StashOverview = {
  /** The currency the type's latest prices are in; null when poe.ninja names none, which it does only for a type it lists nothing for. */
  readonly pricedIn: ItemId | null;
  readonly items: readonly StashItem[];
};

export type HistoryPoint = {
  readonly day: IsoDay;
  readonly rate: Rate;
  readonly volume: Volume;
};

/** How many listings poe.ninja priced the item from on one day; never a Volume. */
export type ListingCount = Brand<number, "ListingCount">;

/** A Stash item's average daily listing count over a Window; never a Volume, and not one day's ListingCount. */
export type AverageListings = Brand<number, "AverageListings">;

/** One day of a Stash item, its rate in the currency poe.ninja priced it in that day, which the history itself does not name. */
export type StashPoint = Pick<HistoryPoint, "day" | "rate"> & {
  readonly listings: ListingCount;
};

export type PairHistory = {
  readonly pair: ItemId;
  readonly points: readonly HistoryPoint[];
};

/** Days elapsed since the League's Day 0; an integer, >= 0. */
export type LeagueDay = Brand<number, "LeagueDay">;

/** Brands a whole number of days since Day 0; throws a RangeError unless it is an integer >= 0. */
export function leagueDay(value: number): LeagueDay {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`League day must be an integer >= 0, got ${value}`);
  }
  return value as LeagueDay;
}

/** Brands an average volume; throws a RangeError unless it is finite and >= 0. */
export function volume(value: number): Volume {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Volume must be finite and >= 0, got ${value}`);
  }
  return value as Volume;
}

/** Brands an average daily listing count; throws a RangeError unless it is finite and >= 0. */
export function averageListings(value: number): AverageListings {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `Average listings must be finite and >= 0, got ${value}`,
    );
  }
  return value as AverageListings;
}
