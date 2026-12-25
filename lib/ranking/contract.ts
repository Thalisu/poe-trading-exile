import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType } from "@/lib/economy/realms";
import type {
  Brand,
  ImagePath,
  IsoDay,
  ItemId,
  LeagueDay,
  LeagueName,
  Rate,
  Realm,
  Volume,
} from "@/lib/economy/types";

/** The "Rank by" League is held apart from the others, so it is always one of the selected Leagues. */
export type Selection =
  | { readonly kind: "none" }
  | {
      readonly kind: "some";
      readonly rankBy: LeagueName;
      readonly others: readonly LeagueName[];
    };

export type RankingQuery = {
  readonly realm: Realm;
  readonly base: BaseCurrency;
  readonly type: EconomyType;
  readonly leagues: Selection;
  readonly upTo: LeagueDay;
  readonly lowVolume: "hidden" | "shown";
  readonly volumeFloor: Volume;
};

/** One entry of the Leagues select. */
export type LeagueChoice = {
  readonly name: LeagueName;
  readonly checked: boolean;
};

/** The Realm's Leagues in listing order: latest Day 0 first, a softcore League before its hardcore twin, then by name. */
export type LeagueGroups = {
  readonly current: readonly LeagueChoice[];
  readonly ended: readonly LeagueChoice[];
};

/** The "Up to day" stepper bounds. */
export type UpToRange = { readonly first: LeagueDay; readonly last: LeagueDay };

/** The address resolved against the Realm's stored Leagues: the query to rank, plus what the controls list. */
export type RankingSelection = {
  readonly query: RankingQuery;
  readonly types: readonly EconomyType[];
  readonly leagues: LeagueGroups;
  readonly upToRange: UpToRange;
  /**
   * The Window's end the address asks for, before it is bounded to the selected Leagues. Addresses written from this selection carry
   * it, so a Window bounded by a League still filling widens again as that League's newer days arrive.
   */
  readonly askedUpTo: LeagueDay;
  /** The item the overview panel compares, as the address names it; the panel opens only while it is a visible row. */
  readonly item: ItemId | undefined;
};

export type Change = Brand<number, "Change">;

export type Rank = Brand<number, "Rank">;

export type Table = "risers" | "fallers";

export type Reach =
  | { readonly kind: "full" }
  | {
      readonly kind: "capped";
      readonly last: LeagueDay;
      readonly of: LeagueDay;
    }
  | { readonly kind: "unstarted" }
  | { readonly kind: "base-unsynced" };

export type LeagueReach = {
  readonly league: LeagueName;
  readonly reach: Reach;
};

export type SeriesPoint =
  | { readonly kind: "no-data"; readonly day: LeagueDay }
  | { readonly kind: "rate"; readonly day: LeagueDay; readonly rate: Rate };

export type ItemStart =
  | { readonly kind: "day-zero" }
  | { readonly kind: "late"; readonly first: LeagueDay };

export type FloorMark = { readonly kind: "normal" } | { readonly kind: "low" };

export type RankChip =
  | {
      readonly kind: "ranked";
      readonly league: LeagueName;
      readonly rank: Rank;
      readonly table: Table;
      readonly mark: FloorMark;
    }
  | { readonly kind: "under-floor"; readonly league: LeagueName }
  | { readonly kind: "not-traded"; readonly league: LeagueName }
  | { readonly kind: "base-unsynced"; readonly league: LeagueName };

export type StandingOf<Mark extends FloorMark> =
  | {
      readonly kind: "ranked";
      readonly rank: Rank;
      readonly table: Table;
      readonly mark: Mark;
    }
  | { readonly kind: "under-floor" };

export type Standing = StandingOf<FloorMark>;

/** An item as the screen names and draws it; `image` is null for an item stored before the store kept images. */
export type RankedItem = {
  readonly itemId: ItemId;
  readonly name: string;
  readonly image: ImagePath | null;
};

/** What one ranking is about: its type, the items it ranks and what each row carries beside the shared fields. */
export type Market = {
  readonly type: string;
  readonly item: {
    readonly itemId: string;
    readonly name: string;
    readonly image: ImagePath | null;
  };
  readonly row: object;
  readonly facts: { readonly standing: Standing };
};

export type ExchangeMarket = {
  readonly type: EconomyType;
  readonly item: RankedItem;
  readonly row: { readonly volume: Volume };
  readonly facts: { readonly standing: Standing; readonly volume: Volume };
};

export type RankedRowOf<M extends Market> = {
  readonly item: M["item"];
  readonly rank: Rank;
  readonly change: Change;
  readonly series: readonly SeriesPoint[];
  readonly start: ItemStart;
  readonly mark: FloorMark;
  readonly chips: readonly RankChip[];
} & M["row"];

export type RankedRow = RankedRowOf<ExchangeMarket>;

export type RankingAnswerOf<M extends Market> =
  | { readonly kind: "nothing-selected" }
  | {
      readonly kind: "none-synced";
      readonly league: LeagueName;
      readonly type: M["type"];
    }
  | {
      readonly kind: "base-unsynced";
      readonly league: LeagueName;
      readonly base: BaseCurrency;
    }
  | {
      readonly kind: "ranked";
      readonly leagues: readonly [LeagueReach, ...LeagueReach[]];
      readonly risers: readonly RankedRowOf<M>[];
      readonly fallers: readonly RankedRowOf<M>[];
    };

export type RankingAnswer = RankingAnswerOf<ExchangeMarket>;

/** Rate over the rate at the item's first data point inside the Window, times 100: 100 at that point. */
export type Index = Brand<number, "Index">;

export type ComparedPoint =
  | { readonly kind: "no-data"; readonly day: LeagueDay }
  | {
      readonly kind: "rate";
      readonly day: LeagueDay;
      readonly rate: Rate;
      readonly index: Index;
    };

export type LeagueFactsOf<M extends Market> = {
  readonly first: { readonly day: LeagueDay; readonly rate: Rate };
  readonly last: { readonly day: LeagueDay; readonly rate: Rate };
  readonly change: Change;
} & M["facts"];

export type LeagueFacts = LeagueFactsOf<ExchangeMarket>;

export type LeagueComparisonOf<M extends Market> =
  | {
      readonly kind: "traded";
      readonly league: LeagueName;
      readonly dayZero: IsoDay;
      readonly start: ItemStart;
      readonly reach: Exclude<Reach, { readonly kind: "unstarted" }>;
      readonly series: readonly ComparedPoint[];
      readonly facts: LeagueFactsOf<M>;
    }
  | {
      readonly kind: "not-traded";
      readonly league: LeagueName;
      readonly dayZero: IsoDay;
      readonly reach: Exclude<Reach, { readonly kind: "unstarted" }>;
    }
  | { readonly kind: "base-unsynced"; readonly league: LeagueName }
  | { readonly kind: "not-started"; readonly league: LeagueName };

export type LeagueComparison = LeagueComparisonOf<ExchangeMarket>;

export type Verdict =
  | { readonly kind: "only"; readonly league: LeagueName }
  | {
      readonly kind: "agreement";
      readonly direction: "rose" | "fell";
      readonly agreeing: number;
      readonly of: number;
    };

export type ComparisonAnswerOf<M extends Market> =
  | { readonly kind: "nothing-selected" }
  | {
      readonly kind: "base-unsynced";
      readonly league: LeagueName;
      readonly base: BaseCurrency;
    }
  | { readonly kind: "not-ranked"; readonly league: LeagueName }
  | {
      readonly kind: "compared";
      readonly item: M["item"];
      readonly leagues: readonly [
        LeagueComparisonOf<M>,
        ...LeagueComparisonOf<M>[],
      ];
      readonly verdict: Verdict;
    };

export type ComparisonAnswer = ComparisonAnswerOf<ExchangeMarket>;
