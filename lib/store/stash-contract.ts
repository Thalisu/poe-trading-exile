import type { PivotRates } from "@/lib/economy/conversion";
import type { StashType } from "@/lib/economy/realms";
import type {
  IsoDay,
  ItemId,
  LeagueDay,
  LeagueRef,
  Rate,
  Realm,
  StashItem,
  StashItemId,
  StashOverview,
  StashPoint,
} from "@/lib/economy/types";
import type { Conditional, Etag } from "@/lib/poe-ninja/client";
import type {
  LeagueProgress,
  LeagueReader,
  LeagueSyncState,
} from "@/lib/store/contract";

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

/** One Stash item's days of the Window, ascending, each still in the currency it was priced in. */
type StashHistory = {
  readonly item: StashItem;
  readonly points: readonly PricedStashPoint[];
};

export type StashInputs =
  | { readonly kind: "unstarted" }
  | { readonly kind: "base-unsynced" }
  | {
      readonly kind: "read";
      readonly dayZero: IsoDay;
      /** The latest day of the Window any item of the type holds; Day 0 when none does. */
      readonly lastDay: IsoDay;
      readonly rates: PivotRates;
      /** The type's items with at least one point in the Window, no longer listed ones included. */
      readonly items: readonly StashHistory[];
    };

export type StashInputsReader = {
  /** For one League and one type, in one statement: Day 0, the type's items with their points from Day 0 through Day 0 + throughDay and the Base currency's rates over those days. */
  stashInputs(args: {
    league: LeagueRef;
    type: StashType;
    throughDay: LeagueDay;
    base: ItemId;
  }): Promise<StashInputs>;
};

/** Everything the site reads from the store. */
export type SiteReader = LeagueReader & StashInputsReader;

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
  /** The day currencies of every type the running pass has settled, types with no item left to read included. */
  settledDayCurrencies(args: {
    league: LeagueRef;
  }): Promise<readonly ReadonlyMap<IsoDay, ItemId>[]>;
  /** In one transaction: upserts the answer's points and etag, settles the item, and counts it once per pass. An answered day stored before against another currency is replaced. `unchanged` and `missing` settle the item and leave its history as stored. With `keepPending` the answer is stored but the item is neither settled nor counted. */
  recordStashItem(args: {
    league: LeagueRef;
    type: StashType;
    itemId: StashItemId;
    answer: PricedStashAnswer;
    at: Date;
    keepPending?: boolean;
  }): Promise<void>;
  completeStashPass(args: { league: LeagueRef; at: Date }): Promise<void>;
  close(): Promise<void>;
};
