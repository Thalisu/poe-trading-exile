import type postgres from "postgres";
import type { StashType } from "@/lib/economy/realms";
import { connectStore } from "@/lib/store/league-store";
import type { StashStore } from "@/lib/store/stash-contract";
import { connectStashStore } from "@/lib/store/stash-store";
import {
  localDatabase as localDatabaseAt,
  localE2eDatabaseUrl,
} from "@/test/helpers/local-database";
import type {
  IsoDay,
  LeagueName,
  ListingCount,
  Rate,
  StashItemId,
  StashVariant,
} from "@/lib/economy/types";
import {
  corePair,
  type HistoryDay,
  type LeagueSeed,
  type StashItemSeed,
} from "../data/league";

const localDatabase = () => localDatabaseAt(localE2eDatabaseUrl);

/** The `item_history` rows of `days` for the League's item `itemId`, dated from its Day 0 and stored against its Core primary. */
function historyRows(
  seed: LeagueSeed,
  itemId: string,
  days: readonly HistoryDay[],
) {
  if (days.length === 0) return [];
  if (seed.start.kind !== "known")
    throw new Error(
      `League ${seed.name} seeds history for ${itemId} without a known Day 0`,
    );
  const { corePair, dayZero } = seed.start;
  return days.map(({ day, rate, volume }) => ({
    realm: seed.realm,
    league: seed.name,
    item_id: itemId,
    pair: corePair.primary,
    day: new Date(Date.parse(dayZero) + day * 86_400_000)
      .toISOString()
      .slice(0, 10),
    rate,
    volume,
  }));
}

/** Stores `rows`, each item's days later than the ones it already holds. */
async function insertHistory(
  sql: postgres.Sql | postgres.TransactionSql,
  rows: ReturnType<typeof historyRows>,
): Promise<void> {
  if (rows.length === 0) return;
  await sql`
    insert into currencies (item_id)
    select distinct pair from unnest(${rows.map(({ pair }) => pair)}::text[]) as t(pair)
    where not exists (select 1 from currencies c where c.item_id = t.pair)
    on conflict do nothing
  `;
  await sql`
    insert into item_history as h (item_row_id, pair_id, days, rates, volumes)
    select i.id, c.id, array_agg(r.day order by r.day), array_agg(r.rate order by r.day), array_agg(r.volume order by r.day)
    from jsonb_to_recordset(${sql.json(rows)}) as r(realm text, league text, item_id text, pair text, day date, rate float8, volume float8)
    join items i on i.realm = r.realm and i.league = r.league and i.item_id = r.item_id
    join currencies c on c.item_id = r.pair
    group by i.id, c.id
    on conflict (item_row_id, pair_id) do update
    set days = h.days || excluded.days, rates = h.rates || excluded.rates, volumes = h.volumes || excluded.volumes
  `;
}

/** Writes the League, its items and their history to the local database the `next dev` under test reads. */
export async function insertLeague(seed: LeagueSeed): Promise<void> {
  const items = seed.items.map(
    ({ itemId, name, type, listed, historySynced, image }) => ({
      realm: seed.realm,
      league: seed.name,
      item_id: itemId,
      details_id: itemId,
      type,
      name: name ?? itemId,
      image,
      listed,
      history_synced_at: historySynced ? new Date() : null,
    }),
  );
  const corePair = seed.start.kind === "unread" ? null : seed.start.corePair;
  const dayZero = seed.start.kind === "known" ? seed.start.dayZero : null;
  const history = seed.items.flatMap(({ itemId, history: days }) =>
    historyRows(seed, itemId, days),
  );
  await localDatabase().begin(async (tx) => {
    await tx`
      insert into leagues (realm, name, standing, data_changed_at, core_primary, core_secondary, day_zero)
      values (
        ${seed.realm}, ${seed.name}, ${seed.standing}, ${seed.dataChangedAt},
        ${corePair?.primary ?? null}, ${corePair?.secondary ?? null}, ${dayZero}
      )
    `;
    if (items.length > 0) {
      await tx`
        insert into items ${tx(items, "realm", "league", "item_id", "details_id", "type", "name", "image", "listed", "history_synced_at")}
      `;
    }
    await insertHistory(tx, history);
  });
}

/** Removes the League and every row that references it. */
export async function deleteLeague({
  realm,
  name,
}: Pick<LeagueSeed, "realm" | "name">): Promise<void> {
  await localDatabase().begin(async (tx) => {
    await tx`delete from type_cursors where realm = ${realm} and league = ${name}`;
    await tx`delete from items where realm = ${realm} and league = ${name}`;
    await tx`delete from leagues where realm = ${realm} and name = ${name}`;
  });
}

/** Moves the League's last data change to `at`, as a sync pass that stores new rows for it does. */
export async function changeLeagueData({
  realm,
  name,
  at,
}: Pick<LeagueSeed, "realm" | "name"> & { at: Date }): Promise<void> {
  await localDatabase()`update leagues set data_changed_at = ${at} where realm = ${realm} and name = ${name}`;
}

/**
 * Stores more history days for the League's items, keyed by item id, then moves the League's last data change to `at`,
 * as a sync pass that stores new rows does.
 */
export async function storeHistory({
  seed,
  histories,
  at,
}: {
  seed: LeagueSeed;
  histories: Readonly<Record<string, readonly HistoryDay[]>>;
  at: Date;
}): Promise<void> {
  const rows = Object.entries(histories).flatMap(([itemId, days]) =>
    historyRows(seed, itemId, days),
  );
  await insertHistory(localDatabase(), rows);
  await changeLeagueData({ realm: seed.realm, name: seed.name, at });
}

/** Marks the League's item `itemId` as having its history captured at `at`, as a sync run does once it has stored that history. */
export async function markItemSynced({
  realm,
  name,
  itemId,
  at,
}: Pick<LeagueSeed, "realm" | "name"> & {
  itemId: string;
  at: Date;
}): Promise<void> {
  await localDatabase()`
    update items set history_synced_at = ${at} where realm = ${realm} and league = ${name} and item_id = ${itemId}
  `;
}

const defaultStashType: StashType = "UniqueWeapon";

async function withStashStore(
  run: (store: StashStore) => Promise<void>,
): Promise<void> {
  const store = connectStashStore({ databaseUrl: localE2eDatabaseUrl });
  try {
    await run(store);
  } finally {
    await store.close();
  }
}

const leagueRef = ({ realm, name }: Pick<LeagueSeed, "realm" | "name">) => ({
  realm,
  name: name as LeagueName,
});

/**
 * Starts a Stash pass of the poe1 League, none of its items settled yet, through the store, as a sync run does on reading its
 * Stash overviews. It lists `itemIds` as Unique Weapons and each of `items` under its own type. A pass unlists every item it
 * does not name, so all of a League's types go in one call.
 */
export async function startStashPass({
  seed,
  itemIds = [],
  items = [],
}: {
  seed: LeagueSeed;
  itemIds?: readonly string[];
  items?: readonly StashItemSeed[];
}): Promise<void> {
  const listed: readonly StashItemSeed[] = [
    ...itemIds.map((itemId) => ({ itemId, type: defaultStashType })),
    ...items,
  ];
  const types = [...new Set(listed.map(({ type }) => type))];
  await withStashStore(async (store) => {
    await store.beginStashPass({
      league: leagueRef(seed),
      listings: types.map((type) => ({
        type,
        answer: {
          kind: "fresh",
          value: {
            pricedIn: corePair.primary,
            items: listed
              .filter((item) => item.type === type)
              .map(({ itemId, name = itemId, variant = null }) => ({
                itemId: itemId as StashItemId,
                name,
                variant: variant as StashVariant | null,
                image: null,
              })),
          },
          etag: null,
        },
      })),
      at: new Date(),
    });
  });
}

/**
 * Settles items of one stash type, Unique Weapon by default, of the League's running Stash pass with their history, keyed by
 * item id, through the store, as a sync run does item by item. The pass keeps running, whatever is left of it; a day's `volume` is stored as its listing count.
 */
export async function settleStashItems({
  seed,
  type = defaultStashType,
  histories,
}: {
  seed: LeagueSeed;
  type?: StashType;
  histories: Readonly<Record<string, readonly HistoryDay[]>>;
}): Promise<void> {
  await withStashStore(async (store) => {
    for (const [itemId, days] of Object.entries(histories)) {
      await store.recordStashItem({
        league: leagueRef(seed),
        type,
        itemId: itemId as StashItemId,
        answer: {
          kind: "fresh",
          value: historyRows(seed, itemId, days).map(
            ({ pair, day, rate, volume }) => ({
              pair,
              day: day as IsoDay,
              rate: rate as Rate,
              listings: volume as ListingCount,
            }),
          ),
          etag: null,
        },
        at: new Date(),
      });
    }
  });
}

/** Ends the League's running Stash pass at `at`, through the store, as a sync run does once no item is left to settle. */
export async function completeStashPass({
  seed,
  at,
}: {
  seed: LeagueSeed;
  at: Date;
}): Promise<void> {
  await withStashStore((store) =>
    store.completeStashPass({ league: leagueRef(seed), at }),
  );
}

/** Removes every League of the Realm and every row that references them, leaving the Realm with nothing synced. */
async function deleteRealmLeagues(realm: LeagueSeed["realm"]): Promise<void> {
  await localDatabase().begin(async (tx) => {
    await tx`delete from type_cursors where realm = ${realm}`;
    await tx`delete from items where realm = ${realm}`;
    await tx`delete from leagues where realm = ${realm}`;
  });
}

const realmLockKey = (realm: LeagueSeed["realm"]) => `e2e realm ${realm}`;

/**
 * Holds the Realm against `withRealmEmptied` until the returned release runs, so no flow empties it under this flow's seeds.
 * A session advisory lock on the worker's single connection: it also holds against runs from other checkouts on the same
 * database, and a worker that dies drops it. Take it once per Realm per flow; a second take would need a second release.
 */
export async function shareRealm(
  realm: LeagueSeed["realm"],
): Promise<() => Promise<void>> {
  await localDatabase()`select pg_advisory_lock_shared(hashtext(${realmLockKey(realm)}))`;
  return async () => {
    await localDatabase()`select pg_advisory_unlock_shared(hashtext(${realmLockKey(realm)}))`;
  };
}

/**
 * Empties the Realm once every flow holding it through `shareRealm` has let go, runs `run` while no new one may seed it,
 * then lets them in again.
 */
export async function withRealmEmptied<T>(
  realm: LeagueSeed["realm"],
  run: () => Promise<T>,
): Promise<T> {
  await localDatabase()`select pg_advisory_lock(hashtext(${realmLockKey(realm)}))`;
  try {
    await deleteRealmLeagues(realm);
    return await run();
  } finally {
    await localDatabase()`select pg_advisory_unlock(hashtext(${realmLockKey(realm)}))`;
  }
}

/**
 * Runs `run` while no one can read or write the `leagues` table, so whatever a page reads from the store stays on its way
 * until `run` settles, while what it does not read there is still served. The lock covers every Realm, so other flows
 * wait too: keep `run` short. It sits in a transaction on the worker's single connection, so `run` must not call another
 * helper of this file, which would wait forever; a `run` that throws, or a worker that dies, lets go of it.
 */
export async function withLeagueReadsHeld(
  run: () => Promise<void>,
): Promise<void> {
  await localDatabase().begin(async (tx) => {
    await tx`lock table leagues in access exclusive mode`;
    await run();
  });
}

/** The name of every League stored for the Realm, ordered by name. */
export async function realmLeagueNames(
  realm: LeagueSeed["realm"],
): Promise<readonly string[]> {
  const rows = await localDatabase()<
    { name: string }[]
  >`select name from leagues where realm = ${realm} order by name`;
  return rows.map(({ name }) => name);
}

/**
 * Records the Realm's League listing through the store, as a sync run does on reading poe.ninja's index: each of `current`
 * is stored as current, and every other League of the Realm is marked ended. The listing's ETag is kept as stored.
 * It writes across the whole Realm, so it runs inside `withRealmEmptied`, where no other flow's League can be marked.
 */
export async function recordRealmListing({
  realm,
  current,
}: {
  realm: LeagueSeed["realm"];
  current: readonly string[];
}): Promise<void> {
  const store = connectStore({ databaseUrl: localE2eDatabaseUrl });
  try {
    const etag = await store.listingEtag({ realm });
    await store.recordListing({
      realm,
      leagues: current.map((name) => ({
        name: name as LeagueName,
        standing: "current",
      })),
      etag,
    });
  } finally {
    await store.close();
  }
}
