import type { BaseInPivot } from "@/lib/economy/conversion";
import type { EconomyType } from "@/lib/economy/realms";
import type {
  CorePair,
  DetailsId,
  ImagePath,
  HistoryPoint,
  IsoDay,
  ItemId,
  LeagueStart,
  LeagueRef,
  LeagueDay,
  LeagueStanding,
  ListedLeague,
  Realm,
} from "@/lib/economy/types";
import type { Conditional, Etag } from "@/lib/poe-ninja/client";
import type { ItemDetails, Overview } from "@/lib/poe-ninja/schemas";

/** A pass walks every type of a League once; a refresh is a new pass. */
export type LeaguePass =
  | { readonly kind: "unstarted" }
  | { readonly kind: "running"; readonly startedAt: Date }
  | {
      readonly kind: "complete";
      readonly startedAt: Date;
      readonly completedAt: Date;
    };

export type LeagueSyncState = {
  readonly league: LeagueRef;
  readonly standing: LeagueStanding;
  readonly pass: LeaguePass;
  readonly start: LeagueStart;
};

export type LeagueProgress = {
  readonly league: LeagueRef;
  readonly standing: LeagueStanding;
  readonly items: { readonly synced: number; readonly found: number };
  readonly lastUpdated:
    { readonly kind: "never" } | { readonly kind: "at"; readonly at: Date };
};

/** `filling` covers the first full pass only; `synced` holds from its end on, a later pass included. */
export type StashProgress =
  | { readonly kind: "unread" }
  | {
      readonly kind: "filling";
      readonly done: number;
      readonly total: number;
    }
  | { readonly kind: "synced"; readonly lastCompletedAt: Date };

/** A League's progress, its start and its Stash pass, as one read. */
export type LeagueReport = LeagueProgress &
  Pick<LeagueSyncState, "start"> & {
    /** League days from Day 0 to the latest day the store holds for the League, any item; 0 when Day 0 is unknown or nothing is held. */
    readonly lastLeagueDay: LeagueDay;
    readonly stash: StashProgress;
    /** Opaque; differs once the League's Stash pass begins, settles an item or ends. */
    readonly stashRevision: string;
  };

export type TypeCursor =
  | { readonly kind: "unread"; readonly overviewEtag: Etag | null }
  | { readonly kind: "items"; readonly pending: readonly PendingItem[] }
  | { readonly kind: "complete" };

export type PendingItem = {
  readonly itemId: ItemId;
  readonly detailsId: DetailsId;
  readonly etag: Etag | null;
};

/** One item of the type with history in the League, its points against the Pivot currency only. */
export type PivotHistory = {
  readonly itemId: ItemId;
  readonly name: string;
  /** The item's image path on the PoE CDN; null for an item stored before the store kept images, until its next overview. */
  readonly image: ImagePath | null;
  /** Days from Day 0 through Day 0 + throughDay, ascending. */
  readonly points: readonly HistoryPoint[];
};

/**
 * The Base currency as the store holds it in one League; `unsynced` when the Base item's history
 * has not been synced in that League (`items.history_synced_at` null or the item absent).
 */
export type BaseRead = BaseInPivot | { readonly kind: "unsynced" };

export type RankingInputs =
  | { readonly kind: "unstarted" }
  | {
      readonly kind: "read";
      readonly dayZero: IsoDay;
      readonly pivot: ItemId;
      /** The latest day the store holds for the League, any item; Day 0 when it holds none. */
      readonly lastDay: IsoDay;
      readonly base: BaseRead;
      /** The type's items with at least one point; empty when none are synced. The Pivot itself is at rate 1 on the Base's days, with the Base's volume, and absent when it is the Base. */
      readonly items: readonly PivotHistory[];
    };

/**
 * Every `record*` method that takes an answer stores the answer's rows and its etag in one transaction,
 * so a stored etag always stands for rows that are stored; an `unchanged` answer writes nothing.
 */
export type LeagueStore = {
  listingEtag(args: { realm: Realm }): Promise<Etag | null>;
  recordListing(args: {
    realm: Realm;
    leagues: readonly ListedLeague[];
    etag: Etag | null;
  }): Promise<void>;
  leagueStates(args: { realm: Realm }): Promise<readonly LeagueSyncState[]>;
  /**
   * Per League of the Realm, the listed items with history captured out of the listed items found,
   * and when its data last changed.
   */
  leagueProgress(args: { realm: Realm }): Promise<readonly LeagueProgress[]>;
  /** Per League of the Realm, ordered by name: its progress, its start and its Stash pass, read in one statement. */
  leagueReports(args: { realm: Realm }): Promise<readonly LeagueReport[]>;
  /** For one League, in one statement: Day 0, the Pivot currency, the type's items with their points against the Pivot and the Base currency's own points against the Pivot, from Day 0 through Day 0 + throughDay. */
  rankingInputs(args: {
    league: LeagueRef;
    type: EconomyType;
    throughDay: LeagueDay;
    base: ItemId;
  }): Promise<RankingInputs>;
  recordDayZero(args: {
    league: LeagueRef;
    corePair: CorePair;
    dayZero: IsoDay;
  }): Promise<void>;
  beginPass(args: { league: LeagueRef; at: Date }): Promise<void>;
  typeCursor(args: {
    league: LeagueRef;
    type: EconomyType;
  }): Promise<TypeCursor>;
  recordOverview(args: {
    league: LeagueRef;
    type: EconomyType;
    answer: Conditional<Overview>;
  }): Promise<void>;
  recordItem(args: {
    league: LeagueRef;
    type: EconomyType;
    itemId: ItemId;
    answer: Conditional<ItemDetails>;
    at: Date;
  }): Promise<void>;
  completeType(args: { league: LeagueRef; type: EconomyType }): Promise<void>;
  completePass(args: { league: LeagueRef; at: Date }): Promise<void>;
  close(): Promise<void>;
};

/** The narrowed view a progress reader, such as a route handler, takes. */
export type LeagueProgressReader = Pick<
  LeagueStore,
  "leagueProgress" | "close"
>;

/** The narrowed view the site takes: it reads League reports and ranking inputs and never writes. */
export type LeagueReader = Pick<
  LeagueStore,
  "leagueReports" | "rankingInputs" | "close"
>;
