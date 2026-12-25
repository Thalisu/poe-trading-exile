import postgres from "postgres";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import type { StashType } from "@/lib/economy/realms";
import type {
  IsoDay,
  ItemId,
  LeagueName,
  LeagueStanding,
  Rate,
  Realm,
  StashItemId,
} from "@/lib/economy/types";
import type { Etag } from "@/lib/poe-ninja/client";
import type {
  PendingStashType,
  StashPass,
  StashStore,
} from "@/lib/store/stash-contract";

type PassRow = {
  startedAt: Date | null;
  running: boolean | null;
  lastCompletedAt: Date | null;
};

function passOf({ startedAt, running, lastCompletedAt }: PassRow): StashPass {
  if (startedAt === null) return { kind: "unstarted" };
  if (running || lastCompletedAt === null) {
    return {
      kind: "running",
      startedAt,
      lastCompleted:
        lastCompletedAt === null
          ? { kind: "never" }
          : { kind: "at", at: lastCompletedAt },
    };
  }
  return { kind: "complete", startedAt, completedAt: lastCompletedAt };
}

function dayCurrencyMap(
  stored: Record<IsoDay, ItemId>,
): ReadonlyMap<IsoDay, ItemId> {
  return new Map(Object.entries(stored) as [IsoDay, ItemId][]);
}

export function connectStashStore(args: { databaseUrl: string }): StashStore {
  // Supavisor transaction mode (6543) shares server connections, so named prepared statements are not found.
  const sql = postgres(args.databaseUrl, {
    onnotice: () => {},
    prepare: false,
  });
  return {
    async stashStates({ realms }) {
      const rows = await sql<
        (PassRow & {
          realm: Realm;
          name: LeagueName;
          standing: LeagueStanding;
          lastDay: IsoDay | null;
        })[]
      >`
        select l.realm, l.name, l.standing, to_char(l.last_day, 'YYYY-MM-DD') as "lastDay",
          p.started_at as "startedAt", p.running, p.last_completed_at as "lastCompletedAt"
        from leagues l
        left join stash_passes p on p.realm = l.realm and p.league = l.name
        where l.realm = any(${[...realms]}::text[])
        order by l.realm, l.name
      `;
      return rows.map(({ realm, name, standing, lastDay, ...pass }) => ({
        league: { realm, name },
        standing,
        lastDay,
        pass: passOf(pass),
      }));
    },
    async divinePerExalted({ league }) {
      const rows = await sql<{ day: IsoDay; rate: Rate }[]>`
        select to_char(day, 'YYYY-MM-DD') as day, rate from item_history
        where realm = ${league.realm} and league = ${league.name}
          and item_id = ${BASE_CURRENCY_ITEMS.exalted} and pair = ${BASE_CURRENCY_ITEMS.divine}
      `;
      return new Map(rows.map(({ day, rate }) => [day, rate]));
    },
    async stashOverviewEtag({ league, type }) {
      const [row] = await sql<{ etag: Etag | null }[]>`
        select overview_etag as etag from stash_overviews
        where realm = ${league.realm} and league = ${league.name} and type = ${type}
      `;
      return row?.etag ?? null;
    },
    async beginStashPass({ league, listings, at }) {
      const nothingListed = new Error("nothing listed");
      try {
        await sql.begin(async (tx) => {
          for (const { type, answer } of listings) {
            if (answer.kind === "unchanged") continue;
            const { items, pricedIn } = answer.value;
            const itemIds = items.map(({ itemId }) => itemId);
            if (items.length > 0) {
              await tx`
                insert into stash_items (realm, league, type, item_id, name, variant, image)
                select ${league.realm}, ${league.name}, ${type}, item_id, name, variant, image
                from unnest(
                  ${itemIds}::text[],
                  ${items.map(({ name }) => name)}::text[],
                  ${items.map(({ variant }) => variant)}::text[],
                  ${items.map(({ image }) => image)}::text[]
                ) as t(item_id, name, variant, image)
                on conflict (realm, league, type, item_id) do update
                set name = excluded.name, variant = excluded.variant, image = excluded.image, listed = true
              `;
            }
            await tx`
              update stash_items set listed = false
              where realm = ${league.realm} and league = ${league.name} and type = ${type}
                and item_id <> all(${itemIds}::text[])
            `;
            await tx`
              insert into stash_overviews (realm, league, type, overview_etag, priced_in)
              values (${league.realm}, ${league.name}, ${type}, ${answer.etag}, ${pricedIn})
              on conflict (realm, league, type) do update
              set overview_etag = excluded.overview_etag, priced_in = excluded.priced_in
            `;
          }
          await tx`
            update stash_overviews set day_currencies = null
            where realm = ${league.realm} and league = ${league.name}
          `;
          await tx`
            update stash_items set listed = false
            where realm = ${league.realm} and league = ${league.name}
              and type <> all(${listings.map(({ type }) => type)}::text[])
          `;
          const [{ total }] = await tx<{ total: number }[]>`
            select count(*)::int as total from stash_items
            where realm = ${league.realm} and league = ${league.name} and listed
          `;
          // Thrown to roll the listings back.
          if (total === 0) throw nothingListed;
          await tx`
            insert into stash_passes (realm, league, started_at, running, total, settled)
            values (
              ${league.realm}, ${league.name},
              greatest(
                ${at}::timestamptz,
                (select max(settled_at) + interval '1 millisecond' from stash_items
                 where realm = ${league.realm} and league = ${league.name})
              ),
              true, ${total}, 0
            )
            on conflict (realm, league) do update
            set started_at = excluded.started_at, running = true, total = excluded.total, settled = 0
          `;
        });
      } catch (error) {
        if (error === nothingListed) return { kind: "nothing-listed" };
        throw error;
      }
      return { kind: "begun" };
    },
    async pendingStashItems({ league }) {
      const rows = await sql<
        {
          type: StashType;
          pricedIn: ItemId | null;
          dayCurrencies: Record<IsoDay, ItemId> | null;
          itemId: StashItemId;
          etag: Etag | null;
        }[]
      >`
        select i.type, o.priced_in as "pricedIn", o.day_currencies as "dayCurrencies", i.item_id as "itemId", i.history_etag as etag
        from stash_items i
        join stash_passes p on p.realm = i.realm and p.league = i.league
        left join stash_overviews o on o.realm = i.realm and o.league = i.league and o.type = i.type
        where i.realm = ${league.realm} and i.league = ${league.name} and i.listed
          and (i.settled_at is null or i.settled_at < p.started_at)
        order by i.type, i.item_id
      `;
      const pending = new Map<
        StashType,
        PendingStashType & { items: PendingStashType["items"][number][] }
      >();
      for (const { type, pricedIn, dayCurrencies, itemId, etag } of rows) {
        if (pricedIn === null) {
          throw new Error(
            `No currency stored for the ${type} items of ${league.realm} League ${league.name}`,
          );
        }
        let group = pending.get(type);
        if (group === undefined) {
          group = {
            type,
            pricedIn,
            dayCurrencies:
              dayCurrencies === null ? null : dayCurrencyMap(dayCurrencies),
            items: [],
          };
          pending.set(type, group);
        }
        group.items.push({ itemId, etag });
      }
      return [...pending.values()];
    },
    async recordDayCurrencies({ league, type, currencies }) {
      await sql`
        update stash_overviews set day_currencies = ${sql.json(Object.fromEntries(currencies))}
        where realm = ${league.realm} and league = ${league.name} and type = ${type}
      `;
    },
    async settledDayCurrencies({ league }) {
      const rows = await sql<{ dayCurrencies: Record<IsoDay, ItemId> }[]>`
        select day_currencies as "dayCurrencies" from stash_overviews
        where realm = ${league.realm} and league = ${league.name} and day_currencies is not null
      `;
      return rows.map(({ dayCurrencies }) => dayCurrencyMap(dayCurrencies));
    },
    async recordStashItem({ league, type, itemId, answer, at, keepPending }) {
      await sql.begin(async (tx) => {
        const [item] = await tx<{ pending: boolean; startedAt: Date }[]>`
          select i.listed and (i.settled_at is null or i.settled_at < p.started_at) as pending,
            p.started_at as "startedAt"
          from stash_items i
          join stash_passes p on p.realm = i.realm and p.league = i.league
          where i.realm = ${league.realm} and i.league = ${league.name} and i.type = ${type} and i.item_id = ${itemId}
          for update of i
        `;
        if (item === undefined) {
          throw new Error(
            `No ${type} item ${itemId} in a pass of ${league.realm} League ${league.name}`,
          );
        }
        if (answer.kind === "fresh") {
          const points = answer.value;
          if (points.length > 0) {
            // A day in another currency is moved, not deleted: sync_writer has no delete grant.
            await tx`
              update stash_item_history h set pair = t.pair
              from unnest(
                ${points.map((point) => point.pair)}::text[],
                ${points.map((point) => point.day)}::date[]
              ) as t(pair, day)
              where h.realm = ${league.realm} and h.league = ${league.name} and h.type = ${type} and h.item_id = ${itemId}
                and h.day = t.day and h.pair <> t.pair
            `;
            await tx`
              insert into stash_item_history (realm, league, type, item_id, pair, day, rate, listings)
              select ${league.realm}, ${league.name}, ${type}, ${itemId}, pair, day, rate, listings
              from unnest(
                ${points.map((point) => point.pair)}::text[],
                ${points.map((point) => point.day)}::date[],
                ${points.map((point) => point.rate)}::float8[],
                ${points.map((point) => point.listings)}::int[]
              ) as t(pair, day, rate, listings)
              on conflict (realm, league, type, item_id, pair, day) do update
              set rate = excluded.rate, listings = excluded.listings
              where (stash_item_history.rate, stash_item_history.listings) is distinct from (excluded.rate, excluded.listings)
            `;
          }
          await tx`
            update stash_items set history_etag = ${answer.etag}
            where realm = ${league.realm} and league = ${league.name} and type = ${type} and item_id = ${itemId}
          `;
        }
        if (keepPending) return;
        await tx`
          update stash_items set settled_at = greatest(${at}::timestamptz, ${item.startedAt}::timestamptz)
          where realm = ${league.realm} and league = ${league.name} and type = ${type} and item_id = ${itemId}
        `;
        if (item.pending) {
          await tx`
            update stash_passes set settled = settled + 1
            where realm = ${league.realm} and league = ${league.name}
          `;
        }
      });
    },
    async completeStashPass({ league, at }) {
      await sql`
        update stash_passes set running = false, last_completed_at = ${at}
        where realm = ${league.realm} and league = ${league.name}
      `;
    },
    close: () => sql.end(),
  };
}
