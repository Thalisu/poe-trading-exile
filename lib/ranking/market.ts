import type { BaseCurrency } from "@/lib/economy/conversion";
import type { IsoDay, LeagueDay, LeagueName, Rate } from "@/lib/economy/types";
import type { Market, Selection, Standing } from "@/lib/ranking/contract";

export type MarketHistory<M extends Market> = {
  readonly item: M["item"];
  /** Ascending days, rates already in the Base currency; `amount` is what the market's floor is measured on. */
  readonly points: readonly {
    readonly day: IsoDay;
    readonly rate: Rate;
    readonly amount: number;
  }[];
};

export type MarketRead<M extends Market> =
  | { readonly kind: "unstarted" }
  | { readonly kind: "base-unsynced" }
  | {
      readonly kind: "read";
      readonly dayZero: IsoDay;
      readonly lastDay: IsoDay;
      readonly items: readonly MarketHistory<M>[];
    };

export type LeagueRead<M extends Market> = {
  readonly league: LeagueName;
  readonly read: MarketRead<M>;
};

type LeaguesRead<M extends Market> =
  | { readonly kind: "none" }
  | {
      readonly kind: "some";
      readonly rankBy: LeagueRead<M>;
      readonly others: readonly LeagueRead<M>[];
    };

export type MarketMeasure<M extends Market> = {
  readonly floor: number;
  readonly row: (args: { average: number }) => M["row"];
  readonly facts: (args: { average: number; standing: Standing }) => M["facts"];
};

export type MarketReading<M extends Market> = {
  readonly type: M["type"];
  readonly base: BaseCurrency;
  readonly upTo: LeagueDay;
  readonly underFloor: "hidden" | "shown";
  readonly measure: MarketMeasure<M>;
  readonly leagues: LeaguesRead<M>;
};

/** Reads every selected League once, in parallel. */
export async function readLeagues<M extends Market>({
  leagues,
  read,
}: {
  leagues: Selection;
  read: (league: LeagueName) => Promise<MarketRead<M>>;
}): Promise<LeaguesRead<M>> {
  switch (leagues.kind) {
    case "none":
      return { kind: "none" };
    case "some": {
      const readLeague = async (league: LeagueName) => ({
        league,
        read: await read(league),
      });
      const [rankBy, others] = await Promise.all([
        readLeague(leagues.rankBy),
        Promise.all(leagues.others.map(readLeague)),
      ]);
      return { kind: "some", rankBy, others };
    }
  }
}
