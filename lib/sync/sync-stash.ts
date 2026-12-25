import type { Clock } from "@/lib/clock";
import { STASH_TYPES, type StashType } from "@/lib/economy/realms";
import type {
  IsoDay,
  ItemId,
  LeagueRef,
  Realm,
  StashItemId,
  StashPoint,
} from "@/lib/economy/types";
import {
  createPoeNinjaClient,
  PoeNinjaError,
  type Fetch,
  type StashHistoryAnswer,
} from "@/lib/poe-ninja/client";
import type {
  PricedStashAnswer,
  StashListing,
  StashStore,
} from "@/lib/store/stash-contract";
import {
  poe2StashTypes,
  type PricedStashType,
} from "@/lib/sync/priced-stash-types";
import type {
  CurrencyOn,
  HistoryRead,
  ReadHistory,
} from "@/lib/sync/stash-day-currencies";
import { stashTurns } from "@/lib/sync/stash-turns";

/** Adds a failed request to `failures`; rethrows one that turns the whole client away, so the run sends nothing after it. */
function keepFailure(failures: unknown[], error: unknown): void {
  if (
    error instanceof PoeNinjaError &&
    error.failure.kind === "exhausted" &&
    (error.failure.status === 429 || error.failure.status === 503)
  ) {
    throw error;
  }
  failures.push(error);
}

/** `answer` with each point priced; dropping a point drops the etag, so no later "unchanged" stands for a day never stored. */
function pricedAnswer(
  answer: StashHistoryAnswer,
  currencyOn: (day: IsoDay) => ItemId | undefined,
): PricedStashAnswer {
  if (answer.kind !== "fresh") return answer;
  const value = answer.value.flatMap((point) => {
    const pair = currencyOn(point.day);
    return pair === undefined ? [] : [{ ...point, pair }];
  });
  return {
    kind: "fresh",
    value,
    etag: value.length === answer.value.length ? answer.etag : null,
  };
}

async function syncStashType(args: {
  league: LeagueRef;
  priced: PricedStashType;
  readHistory: ReadHistory;
  clock: Clock;
  store: StashStore;
}): Promise<void> {
  const { league, readHistory, store } = args;
  const { pending, answers, currencyOn, mayYetSettle, settleAgain } =
    args.priced;
  const record = (
    itemId: StashItemId,
    history: StashHistoryAnswer,
    currencies: CurrencyOn,
    keepPending: boolean,
  ) =>
    store.recordStashItem({
      league,
      type: pending.type,
      itemId,
      answer: pricedAnswer(history, currencies),
      at: new Date(args.clock.now()),
      keepPending,
    });
  const lacking = new Map<StashItemId, StashHistoryAnswer>();
  const lackingPoints = new Map<StashItemId, readonly StashPoint[]>();
  for (const { itemId, etag } of pending.items) {
    const history =
      answers.get(itemId) ?? (await readHistory({ itemId, etag }));
    if (history.kind === "failed") continue;
    let lacksADay = false;
    if (
      history.kind === "fresh" &&
      history.value.some(({ day }) => currencyOn(day) === undefined)
    ) {
      lacksADay = true;
      lacking.set(itemId, history);
      lackingPoints.set(itemId, history.value);
    }
    // Recorded now as well as after `settleAgain`, so a run cut before it keeps the days already priced.
    await record(itemId, history, currencyOn, lacksADay);
  }
  if (lacking.size === 0) return;
  const settledOn = await settleAgain(lackingPoints);
  for (const [itemId, history] of lacking) {
    const keepPending =
      history.kind === "fresh" &&
      history.value.some(
        ({ day }) => settledOn(day) === undefined && mayYetSettle(day),
      );
    await record(itemId, history, settledOn, keepPending);
  }
}

/** The overview of every type of the League's stash list; null when a request for one rejected. */
async function stashListings(args: {
  league: LeagueRef;
  client: ReturnType<typeof createPoeNinjaClient>;
  store: StashStore;
  failures: unknown[];
}): Promise<readonly StashListing[] | null> {
  const { league, client, store } = args;
  const listings: StashListing[] = [];
  for (const type of STASH_TYPES[league.realm]) {
    const etag = await store.stashOverviewEtag({ league, type });
    try {
      const answer = await client.stashOverview({ league, type, etag });
      listings.push({ type, answer });
    } catch (error) {
      keepFailure(args.failures, error);
      return null;
    }
  }
  return listings;
}

/**
 * Gives each stored League of the Realms the Stash pass `stashTurns` says is due, if any. A turn that
 * begins a pass reads the overview of every type of the Realm's stash list, sent with the stored etag,
 * before the store starts the pass with its total; a League with nothing listed is left with nothing
 * written. A turn that resumes a running pass reads no overview. Either way the history
 * of each pending item is then read and recorded, and the pass completed. In PoE 1 every day is recorded
 * against its type's currency. In PoE 2 that currency holds for the latest day only, so a sample of each
 * type's pending items is read first, without etags, to settle the currency of each day; a resumed pass adds the
 * days its sample settles to the ones its earlier runs recorded. Every type is sampled before any item is recorded,
 * and a day a type cannot settle takes the currency of the types that did, when they all agree. An item with a
 * day still unsettled is recorded without it and stays pending until every item of its type is read; those
 * histories and the sample then settle the days again, as the sample may hold too few items listed that day.
 * A day left unsettled after that is not recorded, as a guessed currency would store a wrong rate, and its item
 * is recorded without an etag, so its next read asks for the whole history.
 * When a sample request failed and no history read reaches the latest day, the type's currency dates no day of them.
 * An item left with an unsettled day stays pending when a sample request that failed might have settled the day, and is settled otherwise.
 * A 404 to an item's history settles that item with nothing recorded, and its next pass asks again. Any
 * other failed history request leaves its item pending and its League's pass running; the run goes on and
 * rejects with the first such failure once every turn has been taken. A PoE 2 type left with no currency by such
 * failures stays pending whole. A failed overview request likewise leaves
 * its League with no pass begun, to be tried again by a later run. A request the client gives up on after a
 * 429 or 503 rejects and ends the run at once.
 */
export async function syncStash(args: {
  realms: readonly Realm[];
  fetch: Fetch;
  clock: Clock;
  store: StashStore;
}): Promise<void> {
  const { store } = args;
  const client = createPoeNinjaClient({ fetch: args.fetch, clock: args.clock });
  const states = await store.stashStates({ realms: args.realms });
  const turns = stashTurns({ states, now: args.clock.now() });
  const failures: unknown[] = [];
  for (const { kind, league, lastDay } of turns) {
    if (kind === "begin") {
      const listings = await stashListings({ league, client, store, failures });
      if (listings === null) continue;
      const start = await store.beginStashPass({
        league,
        listings,
        at: new Date(args.clock.now()),
      });
      if (start.kind === "nothing-listed") continue;
    }
    const divinePerExalted =
      league.realm === "poe2" ? await store.divinePerExalted({ league }) : null;
    const failuresBefore = failures.length;
    const historyReader =
      (type: StashType): ReadHistory =>
      ({ itemId, etag }) =>
        client
          .stashHistory({ league, type, itemId, lastDay, etag })
          .catch((error: unknown): HistoryRead => {
            keepFailure(failures, error);
            return { kind: "failed" };
          });
    const pendingTypes = await store.pendingStashItems({ league });
    const pricedTypes: readonly PricedStashType[] =
      divinePerExalted === null
        ? pendingTypes.map((pending) => ({
            pending,
            answers: new Map(),
            currencyOn: () => pending.pricedIn,
            mayYetSettle: () => false,
            settleAgain: async () => () => pending.pricedIn,
          }))
        : await poe2StashTypes({
            league,
            pendingTypes,
            latestDay:
              lastDay ??
              (new Date(args.clock.now()).toISOString().slice(0, 10) as IsoDay),
            divinePerExalted,
            historyReader,
            store,
          });
    for (const priced of pricedTypes) {
      await syncStashType({
        league,
        priced,
        readHistory: historyReader(priced.pending.type),
        clock: args.clock,
        store,
      });
    }
    if (failures.length > failuresBefore) continue;
    await store.completeStashPass({ league, at: new Date(args.clock.now()) });
  }
  if (failures.length > 0) throw failures[0];
}
