import type { Clock } from "@/lib/clock";
import { REALM_TYPES } from "@/lib/economy/realms";
import type {
  CorePair,
  IsoDay,
  LeagueRef,
  ListedLeague,
  Realm,
} from "@/lib/economy/types";
import {
  createPoeNinjaClient,
  PoeNinjaError,
  type Conditional,
  type Fetch,
} from "@/lib/poe-ninja/client";
import type {
  IndexState,
  ItemDetails,
  Overview,
} from "@/lib/poe-ninja/schemas";
import type { LeagueStore, LeagueSyncState } from "@/lib/store/contract";

const permanentLeagues: ReadonlySet<string> = new Set(["Standard", "Hardcore"]);

function selectLeagues(indexState: IndexState): ListedLeague[] {
  const listed = [
    ...indexState.economyLeagues.map((league) => ({
      league,
      standing: "current" as const,
    })),
    ...indexState.oldEconomyLeagues.map((league) => ({
      league,
      standing: "ended" as const,
    })),
  ];
  return listed
    .filter(
      ({ league }) => !league.isPrivate && !permanentLeagues.has(league.name),
    )
    .map(({ league, standing }) => ({ name: league.name, standing }));
}

/** A complete pass of a current League is followed by a new one at most this often, measured from the last pass's start. */
export const REFRESH_INTERVAL_MS = 30 * 60 * 1000;

function actionFor(
  state: LeagueSyncState | undefined,
  now: number,
): "skip" | "resume" | "begin" {
  if (state?.pass.kind === "running") return "resume";
  if (state?.pass.kind !== "complete") return "begin";
  if (state.standing === "ended") return "skip";
  return now - state.pass.startedAt.getTime() < REFRESH_INTERVAL_MS
    ? "skip"
    : "begin";
}

function dayZeroOf(
  corePair: CorePair,
  details: ItemDetails,
): IsoDay | undefined {
  let earliest: IsoDay | undefined;
  for (const pair of details.pairs) {
    if (pair.pair !== corePair.primary) continue;
    for (const { day } of pair.points)
      if (earliest === undefined || day < earliest) earliest = day;
  }
  return earliest;
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof PoeNinjaError &&
    error.failure.kind === "http" &&
    error.failure.status === 404
  );
}

/**
 * Reads each realm's poe.ninja index-state and stores its economy and old economy leagues,
 * leaving out private leagues and the permanent Standard and Hardcore leagues. For each stored
 * league it also stores its Day 0 and the history of every item of every type of the realm's list.
 * Every request is sent with the etag the store holds for an answer to its URL; an answer of
 * "unchanged" leaves what is stored as it is, and the sync goes on with the stored rows. The sync
 * hands answers, etags included, to the store, which writes them with the rows they validate.
 * A run cut short is resumed from the stored cursors: the next run requests none of the items
 * already stored in that pass and stores the rest. An ended league whose pass is complete is
 * never requested again. A current league's complete pass is followed by a new pass once
 * REFRESH_INTERVAL_MS has passed since it started.
 * An item whose details poe.ninja answers 404 is skipped and left unstored: the run goes on, and the
 * league's next pass requests it again. Any other failed request rejects and ends the run.
 */
export async function syncRealms(args: {
  realms: readonly Realm[];
  fetch: Fetch;
  clock: Clock;
  store: LeagueStore;
}): Promise<void> {
  const { store } = args;
  const client = createPoeNinjaClient({ fetch: args.fetch, clock: args.clock });
  for (const realm of args.realms) {
    const listing = await client.indexState({
      realm,
      etag: await store.listingEtag({ realm }),
    });
    let leagues: readonly LeagueRef[];
    if (listing.kind === "fresh") {
      const listed = selectLeagues(listing.value);
      await store.recordListing({ realm, leagues: listed, etag: listing.etag });
      leagues = listed.map(({ name }) => ({ realm, name }));
    } else {
      leagues = (await store.leagueStates({ realm })).map(
        ({ league }) => league,
      );
    }
    const states = await store.leagueStates({ realm });
    for (const league of leagues) {
      const state = states.find(
        (candidate) => candidate.league.name === league.name,
      );
      const action = actionFor(state, args.clock.now());
      if (action === "skip") continue;
      if (action === "begin")
        await store.beginPass({ league, at: new Date(args.clock.now()) });
      for (const [position, type] of REALM_TYPES[realm].entries()) {
        let cursor = await store.typeCursor({ league, type });
        if (cursor.kind === "complete") continue;
        let overview: Conditional<Overview> | undefined;
        if (cursor.kind === "unread") {
          overview = await client.overview({
            realm,
            league: league.name,
            type,
            etag: cursor.overviewEtag,
          });
          await store.recordOverview({ league, type, answer: overview });
          cursor = await store.typeCursor({ league, type });
        }
        if (cursor.kind === "items") {
          let corePair: CorePair | undefined;
          if (position === 0) {
            const start = (await store.leagueStates({ realm })).find(
              ({ league: { name } }) => name === league.name,
            )?.start;
            if (start !== undefined && start.kind !== "unread")
              corePair = start.corePair;
          }
          for (const item of cursor.pending) {
            let details: Conditional<ItemDetails>;
            try {
              details = await client.details({
                realm,
                league: league.name,
                type,
                detailsId: item.detailsId,
                etag: item.etag,
              });
            } catch (error) {
              if (isMissing(error)) continue;
              throw error;
            }
            if (
              corePair !== undefined &&
              item.itemId === corePair.secondary &&
              details.kind === "fresh"
            ) {
              const dayZero = dayZeroOf(corePair, details.value);
              if (dayZero !== undefined)
                await store.recordDayZero({ league, corePair, dayZero });
            }
            await store.recordItem({
              league,
              type,
              itemId: item.itemId,
              answer: details,
              at: new Date(args.clock.now()),
            });
          }
        }
        await store.completeType({ league, type });
      }
      await store.completePass({ league, at: new Date(args.clock.now()) });
    }
  }
}
