import postgres from "postgres";
import { REALM_TYPES } from "@/lib/economy/realms";
import type {
  DetailsId,
  IsoDay,
  ItemId,
  LeagueName,
  LeagueStanding,
} from "@/lib/economy/types";
import type { Etag } from "@/lib/poe-ninja/client";
import type { LeaguePass, LeagueStore } from "@/lib/store/contract";
import { recordCurrencies } from "@/lib/store/currencies";
import {
  queryLeagueProgress,
  queryLeagueReports,
  startOf,
} from "@/lib/store/league-reports";
import { queryRankingInputs } from "@/lib/store/ranking-inputs";

function passOf(startedAt: Date | null, completedAt: Date | null): LeaguePass {
  if (startedAt === null) return { kind: "unstarted" };
  if (completedAt === null) return { kind: "running", startedAt };
  return { kind: "complete", startedAt, completedAt };
}
export function connectStore(args: { databaseUrl: string }): LeagueStore {
  // Supavisor transaction mode (6543) shares server connections, so named prepared statements are not found.
  const sql = postgres(args.databaseUrl, {
    onnotice: () => {},
    prepare: false,
  });
  return {
    async listingEtag({ realm }) {
      const [row] = await sql<{ etag: Etag | null }[]>`
        select index_etag as etag from realm_listings where realm = ${realm}
      `;
      return row?.etag ?? null;
    },
    async recordListing({ realm, leagues, etag }) {
      const rows = leagues.map(({ name, standing }) => ({
        realm,
        name,
        standing,
      }));
      const names = leagues.map(({ name }) => name);
      await sql.begin(async (tx) => {
        if (rows.length > 0) {
          await tx`
            insert into leagues ${tx(rows, "realm", "name", "standing")}
            on conflict (realm, name) do update set standing = excluded.standing
          `;
        }
        await tx`
          update leagues set standing = 'ended'
          where realm = ${realm} and name <> all(${names}::text[])
        `;
        await tx`
          insert into realm_listings (realm, index_etag) values (${realm}, ${etag})
          on conflict (realm) do update set index_etag = excluded.index_etag
        `;
      });
    },
    async leagueStates({ realm }) {
      const rows = await sql<
        {
          name: LeagueName;
          standing: LeagueStanding;
          startedAt: Date | null;
          completedAt: Date | null;
          corePrimary: ItemId | null;
          coreSecondary: ItemId | null;
          dayZero: IsoDay | null;
        }[]
      >`
        select name, standing, pass_started_at as "startedAt", pass_completed_at as "completedAt",
          core_primary as "corePrimary", core_secondary as "coreSecondary", to_char(day_zero, 'YYYY-MM-DD') as "dayZero"
        from leagues where realm = ${realm} order by name
      `;
      return rows.map(
        ({
          name,
          standing,
          startedAt,
          completedAt,
          corePrimary,
          coreSecondary,
          dayZero,
        }) => ({
          league: { realm, name },
          standing,
          pass: passOf(startedAt, completedAt),
          start: startOf(corePrimary, coreSecondary, dayZero),
        }),
      );
    },
    leagueProgress: ({ realm }) => queryLeagueProgress(sql, realm),
    leagueReports: ({ realm }) => queryLeagueReports(sql, realm),
    rankingInputs: (args) => queryRankingInputs(sql, args),
    async recordDayZero({ league, corePair, dayZero }) {
      await sql`
        update leagues
        set core_primary = ${corePair.primary}, core_secondary = ${corePair.secondary}, day_zero = ${dayZero}
        where realm = ${league.realm} and name = ${league.name}
      `;
    },
    // A new pass never starts before the League's latest stored fetch, so a clock that went backwards
    // cannot make the previous pass's fetches count as this pass's.
    async beginPass({ league, at }) {
      await sql.begin(async (tx) => {
        await tx`
          update leagues
          set pass_started_at = greatest(
                ${at}::timestamptz,
                (select max(history_synced_at) + interval '1 millisecond' from items
                 where items.realm = leagues.realm and items.league = leagues.name)
              ),
              pass_completed_at = null
          where realm = ${league.realm} and name = ${league.name}
        `;
        await tx`
          update type_cursors set state = 'unread', after_item_id = null
          where realm = ${league.realm} and league = ${league.name}
        `;
      });
    },
    async typeCursor({ league, type }) {
      const [row] = await sql<
        {
          state: "unread" | "items" | "complete";
          etag: Etag | null;
          after: ItemId | null;
        }[]
      >`
        select state, overview_etag as etag, after_item_id as after from type_cursors
        where realm = ${league.realm} and league = ${league.name} and type = ${type}
      `;
      if (row === undefined) return { kind: "unread", overviewEtag: null };
      if (row.state === "unread")
        return { kind: "unread", overviewEtag: row.etag };
      if (row.state === "complete") return { kind: "complete" };
      const pending = await sql<
        { itemId: ItemId; detailsId: DetailsId; etag: Etag | null }[]
      >`
        select i.item_id as "itemId", i.details_id as "detailsId", i.details_etag as etag
        from items i
        join leagues l on l.realm = i.realm and l.name = i.league
        where i.realm = ${league.realm} and i.league = ${league.name} and i.type = ${type} and i.listed
          and (${row.after}::text is null or i.item_id > ${row.after})
          and (i.history_synced_at is null or l.pass_started_at is null or i.history_synced_at < l.pass_started_at)
        order by i.item_id
      `;
      return { kind: "items", pending };
    },
    async recordOverview({ league, type, answer }) {
      if (answer.kind === "unchanged") {
        await sql`
          insert into type_cursors (realm, league, type, state, after_item_id)
          values (${league.realm}, ${league.name}, ${type}, 'items', null)
          on conflict (realm, league, type) do update set state = 'items', after_item_id = null
        `;
        return;
      }
      const items = answer.value.items;
      const rows = items.map(({ itemId, detailsId, name, image }) => ({
        realm: league.realm,
        league: league.name,
        item_id: itemId,
        details_id: detailsId,
        type,
        name,
        image,
        listed: true,
      }));
      await sql.begin(async (tx) => {
        if (rows.length > 0) {
          await tx`
            insert into items ${tx(rows, "realm", "league", "item_id", "details_id", "type", "name", "image", "listed")}
            on conflict (realm, league, item_id) do update
            set details_id = excluded.details_id, name = excluded.name, image = excluded.image, listed = true
          `;
        }
        await tx`
          update items set listed = false
          where realm = ${league.realm} and league = ${league.name} and type = ${type}
            and item_id <> all(${items.map(({ itemId }) => itemId)}::text[])
        `;
        if (type === REALM_TYPES[league.realm][0]) {
          const { primary, secondary } = answer.value.corePair;
          await tx`
            update leagues
            set day_zero = case when core_primary = ${primary} and core_secondary = ${secondary} then day_zero end,
                core_primary = ${primary}, core_secondary = ${secondary}
            where realm = ${league.realm} and name = ${league.name}
          `;
        }
        await tx`
          insert into type_cursors (realm, league, type, overview_etag, state, after_item_id)
          values (${league.realm}, ${league.name}, ${type}, ${answer.etag}, 'items', null)
          on conflict (realm, league, type) do update
          set overview_etag = excluded.overview_etag, state = 'items', after_item_id = null
        `;
      });
    },
    async recordItem({ league, type, itemId, answer, at }) {
      await sql.begin(async (tx) => {
        if (answer.kind === "fresh") {
          const points = answer.value.pairs.flatMap(({ pair, points }) =>
            points.map((point) => ({ pair, ...point })),
          );
          if (points.length > 0) {
            const pairs = points.map((point) => point.pair);
            // Locked before its history is read: another run recording the item at once would merge with days read before
            // this one's commit, and overwrite them.
            const [item] = await tx<{ id: number }[]>`
              select id from items
              where realm = ${league.realm} and league = ${league.name} and item_id = ${itemId}
              for update
            `;
            if (item === undefined) {
              throw new Error(
                `No item ${itemId} stored for ${league.realm} League ${league.name}`,
              );
            }
            await recordCurrencies(tx, pairs);
            const changed = await tx`
              with answered as (
                select c.id as pair_id, t.day, t.rate, t.volume
                from unnest(
                  ${pairs}::text[],
                  ${points.map((point) => point.day)}::date[],
                  ${points.map((point) => point.rate)}::float8[],
                  ${points.map((point) => point.volume)}::float8[]
                ) as t(pair, day, rate, volume)
                join currencies c on c.item_id = t.pair
              )
              insert into item_history as h (item_row_id, pair_id, days, rates, volumes)
              select ${item.id}::int, pair_id, array_agg(day order by day),
                array_agg(rate order by day), array_agg(volume order by day)
              from (
                select pair_id, day, rate, volume from answered
                union all
                select stored.pair_id, kept.day, kept.rate, kept.volume
                from item_history stored
                cross join lateral unnest(stored.days, stored.rates, stored.volumes) as kept(day, rate, volume)
                where stored.item_row_id = ${item.id}
                  and not exists (select 1 from answered a where a.pair_id = stored.pair_id and a.day = kept.day)
              ) merged
              group by pair_id
              on conflict (item_row_id, pair_id) do update
              set days = excluded.days, rates = excluded.rates, volumes = excluded.volumes
              where (h.days, h.rates, h.volumes) is distinct from (excluded.days, excluded.rates, excluded.volumes)
              returning 1
            `;
            if (changed.length > 0) {
              await tx`
                update leagues set data_changed_at = ${at}
                where realm = ${league.realm} and name = ${league.name}
              `;
            }
          }
          await tx`
            update items set details_etag = ${answer.etag}, history_synced_at = ${at}
            where realm = ${league.realm} and league = ${league.name} and item_id = ${itemId}
          `;
        } else {
          await tx`
            update items set history_synced_at = ${at}
            where realm = ${league.realm} and league = ${league.name} and item_id = ${itemId}
          `;
        }
        await tx`
          update type_cursors set after_item_id = ${itemId}
          where realm = ${league.realm} and league = ${league.name} and type = ${type}
        `;
      });
    },
    async completeType({ league, type }) {
      await sql`
        update type_cursors set state = 'complete', after_item_id = null
        where realm = ${league.realm} and league = ${league.name} and type = ${type}
      `;
    },
    async completePass({ league, at }) {
      await sql`
        update leagues set pass_completed_at = ${at}
        where realm = ${league.realm} and name = ${league.name}
      `;
    },
    close: () => sql.end(),
  };
}
