import { createHash } from "node:crypto";
import type { Clock } from "@/lib/clock";
import type { Realm } from "@/lib/economy/types";
import type { LeagueReport, LeagueStore } from "@/lib/store/contract";
import {
  syncStatusQuerySchema,
  type DataAge,
  type DataVersion,
  type HistoryStart,
  type LeagueItems,
  type Leagues,
  type NewerData,
  type StashItems,
  type SyncStatusQuery,
} from "./contract";

export type SyncStatus = {
  readonly version: DataVersion;
  readonly leagues: Leagues;
};

/** The stored state the tables of a `market` page are ranked from. */
function rankedState(
  market: SyncStatusQuery["market"],
  reports: readonly LeagueReport[],
) {
  const exchange = reports.flatMap(({ league, lastUpdated }) =>
    lastUpdated.kind === "at" ? [[league.name, lastUpdated.at.getTime()]] : [],
  );
  switch (market) {
    case "exchange":
      return exchange;
    // Stash rankings are converted with the Exchange's rates and counted from its Day 0.
    case "stash":
      return [
        exchange,
        reports.map(({ league, stashRevision }) => [
          league.name,
          stashRevision,
        ]),
      ];
    default: {
      const _exhaustive: never = market;
      return _exhaustive;
    }
  }
}

function versionOf(
  market: SyncStatusQuery["market"],
  reports: readonly LeagueReport[],
): DataVersion {
  return createHash("sha256")
    .update(JSON.stringify(rankedState(market, reports)))
    .digest("base64url") as DataVersion;
}

function itemsOf({ synced, found }: LeagueReport["items"]): LeagueItems {
  if (found === 0) return { kind: "unread" };
  if (synced === found) return { kind: "synced", total: found };
  return { kind: "filling", done: synced, total: found };
}

function stashOf(stash: LeagueReport["stash"], now: number): StashItems {
  switch (stash.kind) {
    case "unread":
    case "filling":
      return stash;
    case "synced":
      return {
        kind: "synced",
        ms: Math.max(0, now - stash.lastCompletedAt.getTime()),
      };
    default: {
      const _exhaustive: never = stash;
      return _exhaustive;
    }
  }
}

function historyOf({ kind }: LeagueReport["start"]): HistoryStart {
  switch (kind) {
    case "unread":
    case "awaiting-day-zero":
      return { kind: "waiting-for-day-zero" };
    case "known":
      return { kind: "started" };
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function ageOf({ lastUpdated }: LeagueReport, now: number): DataAge {
  if (lastUpdated.kind === "never") return { kind: "none" };
  return { kind: "aged", ms: Math.max(0, now - lastUpdated.at.getTime()) };
}

/**
 * Reads the Realm's Leagues once and mints the data version of the `market` page from that same
 * snapshot. The Exchange version changes exactly when the set of (League name, last update) pairs
 * changes; the Stash version also changes when a League's Stash pass begins, settles an item or ends.
 */
export async function readSyncStatus(args: {
  reader: Pick<LeagueStore, "leagueReports">;
  clock: Pick<Clock, "now">;
  realm: Realm;
  market: SyncStatusQuery["market"];
}): Promise<SyncStatus> {
  const reports = await args.reader.leagueReports({ realm: args.realm });
  const now = args.clock.now();
  const [first, ...rest] = reports.map((report) => ({
    league: report.league.name,
    standing: report.standing,
    items: itemsOf(report.items),
    stash: stashOf(report.stash, now),
    history: historyOf(report.start),
    age: ageOf(report, now),
  }));
  return {
    version: versionOf(args.market, reports),
    leagues:
      first === undefined
        ? { kind: "none" }
        : { kind: "some", leagues: [first, ...rest] },
  };
}

/** Answers a sync status poll: 400 for a malformed query, else 200 with the status, never cached. */
export async function respondSyncStatus(args: {
  request: Request;
  reader: Pick<LeagueStore, "leagueReports">;
  clock: Pick<Clock, "now">;
}): Promise<Response> {
  const { searchParams } = new URL(args.request.url);
  const query = syncStatusQuerySchema.safeParse({
    realm: searchParams.get("realm"),
    market: searchParams.get("market"),
    shown: searchParams.get("shown"),
  });
  if (!query.success)
    return Response.json({ error: "invalid query" }, { status: 400 });
  const { version, leagues } = await readSyncStatus({
    reader: args.reader,
    clock: args.clock,
    realm: query.data.realm,
    market: query.data.market,
  });
  const newerData: NewerData =
    version === query.data.shown ? { kind: "none" } : { kind: "available" };
  return Response.json(
    { leagues, newerData },
    { headers: { "cache-control": "no-store" } },
  );
}
