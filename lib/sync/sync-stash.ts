import type { Clock } from "@/lib/clock";
import { STASH_TYPES, type StashType } from "@/lib/economy/realms";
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
  /** A sample request failed, so a later run may settle a day `currencies` lacks. */
  readonly partial: boolean;
};

async function sampledCurrencies(args: {
  pending: PendingStashType;
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
}): Promise<TypeCurrencies> {
  const { pending, latestDay, divinePerExalted, readHistory } = args;
  const answers = new Map<StashItemId, HistoryRead>();
  const histories: (readonly StashPoint[])[] = [];
  for (const { itemId } of sampleOf(pending.items)) {
    // An "unchanged" answer would show no prices.
    const answer = await readHistory({ itemId, etag: null });
    answers.set(itemId, answer);
    if (answer.kind === "fresh") histories.push(answer.value);
  }
  const partial = [...answers.values()].some(({ kind }) => kind === "failed");
  // `pricedIn` holds for the latest day only, and a failed request may be the one holding it.
  const reachesLatestDay = histories.some((points) =>
    points.some(({ day }) => day >= latestDay),
  );
  const currencies = settleStashCurrencies({
    histories,
    pricedIn: partial && !reachesLatestDay ? null : pending.pricedIn,
    known: pending.dayCurrencies ?? new Map<IsoDay, ItemId>(),
    divinePerExalted,
  });
  return { answers, currencies, partial };
}

/** A PoE 2 type's currencies for the running pass: the ones its earlier runs recorded and the ones a sample of its pending items adds, recorded together. */
async function passCurrencies(args: {
  league: LeagueRef;
  pending: PendingStashType;
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
  store: StashStore;
}): Promise<TypeCurrencies> {
  const { league, pending, store } = args;
  const sampled = await sampledCurrencies(args);
  await store.recordDayCurrencies({
    league,
    type: pending.type,
    currencies: sampled.currencies,
  });
  return sampled;
}

/** The days settled by at least one of `types` in the same currency by every one that settled them. */
function agreedCurrencies(
  types: readonly ReadonlyMap<IsoDay, ItemId>[],
): ReadonlyMap<IsoDay, ItemId> {
  const agreed = new Map<IsoDay, ItemId>();
  const disputed = new Set<IsoDay>();
  for (const [day, currency] of types.flatMap((currencies) => [
    ...currencies,
  ])) {
    if ((agreed.get(day) ?? currency) !== currency) disputed.add(day);
    agreed.set(day, currency);
  }
  for (const day of disputed) agreed.delete(day);
  return agreed;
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

/** One stash type's pending items, ready to be recorded. */
type PricedStashType = {
  readonly pending: PendingStashType;
  /** Answers already read to settle the currencies, not to be asked for again. */
  readonly answers: ReadonlyMap<StashItemId, HistoryRead>;
  readonly currencyOn: (day: IsoDay) => ItemId | undefined;
  /** Whether a later run may settle a day `currencyOn` has no currency for. */
  readonly mayYetSettle: (day: IsoDay) => boolean;
};

/** Every type's currencies are settled before any item is priced, as one type's unsettled day takes the others'. A type left with no currency by failed requests is left out. */
async function poe2StashTypes(args: {
  league: LeagueRef;
  pendingTypes: readonly PendingStashType[];
  /** The last day of an ended League, today for a current one. */
  latestDay: IsoDay;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  historyReader: (type: StashType) => ReadHistory;
  store: StashStore;
}): Promise<readonly PricedStashType[]> {
  const {
    league,
    pendingTypes,
    latestDay,
    divinePerExalted,
    historyReader,
    store,
  } = args;
  const settled: (TypeCurrencies & { pending: PendingStashType })[] = [];
  for (const pending of pendingTypes) {
    const currencies = await passCurrencies({
      league,
      pending,
      latestDay,
      divinePerExalted,
      readHistory: historyReader(pending.type),
      store,
    });
    settled.push({ pending, ...currencies });
  }
  // From the store: a resumed pass has no pending item of the types an earlier run recorded in full.
  const recorded = await store.settledDayCurrencies({ league });
  const leagueCurrencies = agreedCurrencies(recorded);
  const settledDays = new Set(recorded.flatMap((days) => [...days.keys()]));
  const anyPartial = settled.some(({ partial }) => partial);
  return settled
    .filter(({ currencies, partial }) => !partial || currencies.size > 0)
    .map(({ pending, answers, currencies, partial }) => ({
      pending,
      answers,
      currencyOn: (day) => currencies.get(day) ?? leagueCurrencies.get(day),
      // A day the types dispute stays disputed whatever another type's failed requests hold.
      mayYetSettle: (day) => partial || (anyPartial && !settledDays.has(day)),
    }));
}

async function syncStashType(args: {
  league: LeagueRef;
  priced: PricedStashType;
  readHistory: ReadHistory;
  clock: Clock;
  store: StashStore;
}): Promise<void> {
  const { league, readHistory, store } = args;
  const { pending, answers, currencyOn, mayYetSettle } = args.priced;
  for (const { itemId, etag } of pending.items) {
    const history =
      answers.get(itemId) ?? (await readHistory({ itemId, etag }));
    if (history.kind === "failed") continue;
    await store.recordStashItem({
      league,
      type: pending.type,
      itemId,
      answer: pricedAnswer(history, currencyOn),
      at: new Date(args.clock.now()),
      keepPending:
        history.kind === "fresh" &&
        history.value.some(
          ({ day }) => currencyOn(day) === undefined && mayYetSettle(day),
        ),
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
 * type's pending items is read first, without etags, to settle the currency of each day; a resumed pass adds the
 * days its sample settles to the ones its earlier runs recorded. Every type is sampled before any item is recorded,
 * and a day a type cannot settle takes the currency of the types that did, when they all agree. A day left
 * unsettled is not recorded, and its item is recorded without an etag, so its next read asks for the whole history.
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
