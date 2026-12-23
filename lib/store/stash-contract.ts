import type { StashType } from "@/lib/economy/realms";
import type {
  IsoDay,
  ItemId,
  LeagueRef,
  Rate,
  Realm,
  StashItemId,
  StashOverview,
  StashPoint,
} from "@/lib/economy/types";
import type { Conditional, Etag } from "@/lib/poe-ninja/client";
import type { LeagueProgress, LeagueSyncState } from "@/lib/store/contract";

/** A pass exists only once every stash type's overview is stored, so its total is fixed when it begins. */
export type StashPass =
  | { readonly kind: "unstarted" }
  | {
      readonly kind: "running";
      readonly startedAt: Date;
      /** The end of the last full pass; it survives while this one runs. */
      readonly lastCompleted: LeagueProgress["lastUpdated"];
    }
  | {
      readonly kind: "complete";
      readonly startedAt: Date;
      readonly completedAt: Date;
    };

export type LeagueStashState = Pick<LeagueSyncState, "league" | "standing"> & {
  readonly pass: StashPass;
  /** The last day the League's Exchange history holds (`leagues.last_day`); null when it holds none. */
  readonly lastDay: IsoDay | null;
};

export type StashListing = {
  readonly type: StashType;
  readonly answer: Conditional<StashOverview>;
};

export type StashPassStart =
  { readonly kind: "begun" } | { readonly kind: "nothing-listed" };

/** One stash type's items still to read in the running pass. */
export type PendingStashType = {
  readonly type: StashType;
  /** The currency the type's latest prices are in, as its stored overview names it. */
  readonly pricedIn: ItemId;
  /** The currency of each day as this pass settled it, a day it could not settle absent; null when it has not settled the type's days. */
  readonly dayCurrencies: ReadonlyMap<IsoDay, ItemId> | null;
  readonly items: readonly {
    readonly itemId: StashItemId;
    readonly etag: Etag | null;
  }[];
};

/** A day's rate and listing count, and the currency the rate is against. */
export type PricedStashPoint = StashPoint & { readonly pair: ItemId };

/** An item's history answer once priced; `missing` is a 404. */
export type PricedStashAnswer =
  Conditional<readonly PricedStashPoint[]> | { readonly kind: "missing" };

export type StashStore = {
  /** Every stored League of the Realms, one without a pass included. */
  stashStates(args: {
    realms: readonly Realm[];
  }): Promise<readonly LeagueStashState[]>;
  /** What one exalted is worth in divine on each day the League's Exchange history holds. */
  divinePerExalted(args: {
    league: LeagueRef;
  }): Promise<ReadonlyMap<IsoDay, Rate>>;
  stashOverviewEtag(args: {
    league: LeagueRef;
    type: StashType;
  }): Promise<Etag | null>;
  /** In one transaction: stores every listing with its etag and currency, unlists each item no listing names, and starts the pass with its total, forgetting the last pass's day currencies. An `unchanged` listing keeps its type's stored items. The start is never before the League's latest settled item. When nothing is listed it writes nothing. */
  beginStashPass(args: {
    league: LeagueRef;
    listings: readonly StashListing[];
    at: Date;
  }): Promise<StashPassStart>;
  /** The listed items not settled since the pass started, type by type; a type with none is left out. */
  pendingStashItems(args: {
    league: LeagueRef;
  }): Promise<readonly PendingStashType[]>;
  /** Keeps the currency of each of the type's days for the rest of the running pass. */
  recordDayCurrencies(args: {
    league: LeagueRef;
    type: StashType;
    currencies: ReadonlyMap<IsoDay, ItemId>;
  }): Promise<void>;
  /** In one transaction: upserts the answer's points and etag, settles the item, and counts it once per pass. An answered day stored before against another currency is replaced. `unchanged` and `missing` settle the item and leave its history as stored. */
  recordStashItem(args: {
    league: LeagueRef;
    type: StashType;
    itemId: StashItemId;
    answer: PricedStashAnswer;
    at: Date;
  }): Promise<void>;
  completeStashPass(args: { league: LeagueRef; at: Date }): Promise<void>;
  close(): Promise<void>;
};
