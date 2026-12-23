import type { Clock } from "@/lib/clock";
import { STASH_TYPES } from "@/lib/economy/realms";
import type {
  IsoDay,
  ItemId,
  LeagueRef,
  Rate,
  Realm,
  StashItemId,
  StashPoint,
} from "@/lib/economy/types";
import {
  createPoeNinjaClient,
  PoeNinjaError,
  type Etag,
  type Fetch,
  type StashHistoryAnswer,
} from "@/lib/poe-ninja/client";
import type {
  PendingStashType,
  PricedStashAnswer,
  StashListing,
  StashStore,
} from "@/lib/store/stash-contract";
import { settleStashCurrencies } from "@/lib/sync/stash-currencies";
import { stashTurns } from "@/lib/sync/stash-turns";

const SAMPLE_SIZE = 20;

/** `items` thinned to at most SAMPLE_SIZE, spread evenly over their order. */
function sampleOf<T>(items: readonly T[]): readonly T[] {
  if (items.length <= SAMPLE_SIZE) return items;
  return Array.from(
    { length: SAMPLE_SIZE },
    (_, index) => items[Math.floor((index * items.length) / SAMPLE_SIZE)],
  );
}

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

/** `failed`: the request rejected, so the item is left pending. */
type HistoryRead = StashHistoryAnswer | { readonly kind: "failed" };

type ReadHistory = (args: {
  itemId: StashItemId;
  etag: Etag | null;
}) => Promise<HistoryRead>;

type TypeCurrencies = {
  /** Answers already read to settle the currencies, not to be asked for again. */
  readonly answers: ReadonlyMap<StashItemId, HistoryRead>;
  readonly currencies: ReadonlyMap<IsoDay, ItemId>;
};

async function sampledCurrencies(args: {
  pending: PendingStashType;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
}): Promise<TypeCurrencies | null> {
  const { pending, divinePerExalted, readHistory } = args;
  const answers = new Map<StashItemId, HistoryRead>();
  const histories: (readonly StashPoint[])[] = [];
  for (const { itemId } of sampleOf(pending.items)) {
    // An "unchanged" answer would show no prices.
    const answer = await readHistory({ itemId, etag: null });
    answers.set(itemId, answer);
    if (answer.kind === "fresh") histories.push(answer.value);
  }
  // Currencies settled from nothing only because requests failed would leave every other item with no day.
  const failed = [...answers.values()].some(({ kind }) => kind === "failed");
  if (failed && histories.length === 0) return null;
  const currencies = settleStashCurrencies({
    histories,
    pricedIn: pending.pricedIn,
    divinePerExalted,
  });
  return { answers, currencies };
}

/** A PoE 2 type's currencies for the running pass, sampled and recorded only when the pass has not settled them; null when no sample could be read to settle them. */
async function passCurrencies(args: {
  league: LeagueRef;
  pending: PendingStashType;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
  store: StashStore;
}): Promise<TypeCurrencies | null> {
  const { league, pending, store } = args;
  if (pending.dayCurrencies !== null) {
    return { answers: new Map(), currencies: pending.dayCurrencies };
  }
  const sampled = await sampledCurrencies(args);
  if (sampled === null) return null;
  await store.recordDayCurrencies({
    league,
    type: pending.type,
    currencies: sampled.currencies,
  });
  return sampled;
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
  pending: PendingStashType;
  lastDay: IsoDay | null;
  divinePerExalted: ReadonlyMap<IsoDay, Rate> | null;
  client: ReturnType<typeof createPoeNinjaClient>;
  clock: Clock;
  store: StashStore;
  failures: unknown[];
}): Promise<void> {
  const { league, pending, lastDay, divinePerExalted, client, store } = args;
  const { type, pricedIn, items } = pending;
  const readHistory: ReadHistory = ({ itemId, etag }) =>
    client
      .stashHistory({ league, type, itemId, lastDay, etag })
      .catch((error: unknown): HistoryRead => {
        keepFailure(args.failures, error);
        return { kind: "failed" };
      });
  let settled: TypeCurrencies | null = null;
  if (divinePerExalted !== null) {
    settled = await passCurrencies({
      league,
      pending,
      divinePerExalted,
      readHistory,
      store,
    });
    if (settled === null) return;
  }
  const currencyOn = (day: IsoDay): ItemId | undefined =>
    settled === null ? pricedIn : settled.currencies.get(day);
  for (const { itemId, etag } of items) {
    const history =
      settled?.answers.get(itemId) ?? (await readHistory({ itemId, etag }));
    if (history.kind === "failed") continue;
    await store.recordStashItem({
      league,
      type,
      itemId,
      answer: pricedAnswer(history, currencyOn),
      at: new Date(args.clock.now()),
    });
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
 * type's pending items is read first, without etags, to settle the currency of each day, once per pass: a resumed
 * pass prices against the stored ones. A day left
 * unsettled is not recorded, and its item is recorded without an etag, so its next pass reads the whole history again.
 * A 404 to an item's history settles that item with nothing recorded, and its next pass asks again. Any
 * other failed history request leaves its item pending and its League's pass running; the run goes on and
 * rejects with the first such failure once every turn has been taken. A PoE 2 type none of whose samples
 * could be read because of such failures stays pending whole. A failed overview request likewise leaves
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
    for (const pending of await store.pendingStashItems({ league })) {
      await syncStashType({
        league,
        pending,
        lastDay,
        divinePerExalted,
        client,
        clock: args.clock,
        store,
        failures,
      });
    }
    if (failures.length > failuresBefore) continue;
    await store.completeStashPass({ league, at: new Date(args.clock.now()) });
  }
  if (failures.length > 0) throw failures[0];
}
