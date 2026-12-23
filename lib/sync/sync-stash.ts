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

type ReadHistory = (args: {
  itemId: StashItemId;
  etag: Etag | null;
}) => Promise<StashHistoryAnswer>;

type TypeCurrencies = {
  /** Answers already read to settle the currencies, not to be asked for again. */
  readonly answers: ReadonlyMap<StashItemId, StashHistoryAnswer>;
  readonly currencies: ReadonlyMap<IsoDay, ItemId>;
};

async function sampledCurrencies(args: {
  pending: PendingStashType;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
}): Promise<TypeCurrencies> {
  const { pending, divinePerExalted, readHistory } = args;
  const answers = new Map<StashItemId, StashHistoryAnswer>();
  const histories: (readonly StashPoint[])[] = [];
  for (const { itemId } of sampleOf(pending.items)) {
    // An "unchanged" answer would show no prices.
    const answer = await readHistory({ itemId, etag: null });
    answers.set(itemId, answer);
    if (answer.kind === "fresh") histories.push(answer.value);
  }
  const currencies = settleStashCurrencies({
    histories,
    pricedIn: pending.pricedIn,
    divinePerExalted,
  });
  return { answers, currencies };
}

/** A PoE 2 type's currencies for the running pass, sampled and recorded only when the pass has not settled them. */
async function passCurrencies(args: {
  league: LeagueRef;
  pending: PendingStashType;
  divinePerExalted: ReadonlyMap<IsoDay, Rate>;
  readHistory: ReadHistory;
  store: StashStore;
}): Promise<TypeCurrencies> {
  const { league, pending, store } = args;
  if (pending.dayCurrencies !== null) {
    return { answers: new Map(), currencies: pending.dayCurrencies };
  }
  const sampled = await sampledCurrencies(args);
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
}): Promise<void> {
  const { league, pending, lastDay, divinePerExalted, client, store } = args;
  const { type, pricedIn, items } = pending;
  const readHistory: ReadHistory = ({ itemId, etag }) =>
    client.stashHistory({ league, type, itemId, lastDay, etag });
  const settled =
    divinePerExalted === null
      ? null
      : await passCurrencies({
          league,
          pending,
          divinePerExalted,
          readHistory,
          store,
        });
  const currencyOn = (day: IsoDay): ItemId | undefined =>
    settled === null ? pricedIn : settled.currencies.get(day);
  for (const { itemId, etag } of items) {
    const history =
      settled?.answers.get(itemId) ?? (await readHistory({ itemId, etag }));
    await store.recordStashItem({
      league,
      type,
      itemId,
      answer: pricedAnswer(history, currencyOn),
      at: new Date(args.clock.now()),
    });
  }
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
 * A 404 to an item's history settles that item with nothing recorded, and its next pass asks again; any
 * other failed request rejects and ends the run.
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
  for (const { kind, league, lastDay } of turns) {
    if (kind === "begin") {
      const listings: StashListing[] = [];
      for (const type of STASH_TYPES[league.realm]) {
        const answer = await client.stashOverview({
          league,
          type,
          etag: await store.stashOverviewEtag({ league, type }),
        });
        listings.push({ type, answer });
      }
      const start = await store.beginStashPass({
        league,
        listings,
        at: new Date(args.clock.now()),
      });
      if (start.kind === "nothing-listed") continue;
    }
    const divinePerExalted =
      league.realm === "poe2" ? await store.divinePerExalted({ league }) : null;
    for (const pending of await store.pendingStashItems({ league })) {
      await syncStashType({
        league,
        pending,
        lastDay,
        divinePerExalted,
        client,
        clock: args.clock,
        store,
      });
    }
    await store.completeStashPass({ league, at: new Date(args.clock.now()) });
  }
}
