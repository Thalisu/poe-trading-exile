import type postgres from "postgres";
import { leagueDay } from "@/lib/economy/types";
import type {
  IsoDay,
  ItemId,
  LeagueName,
  LeagueStanding,
  LeagueStart,
  Realm,
} from "@/lib/economy/types";
import type { LeagueProgress, LeagueReport } from "@/lib/store/contract";

export function startOf(
  corePrimary: ItemId | null,
  coreSecondary: ItemId | null,
  dayZero: IsoDay | null,
): LeagueStart {
  if (corePrimary === null || coreSecondary === null) return { kind: "unread" };
  const corePair = { primary: corePrimary, secondary: coreSecondary };
  if (dayZero === null) return { kind: "awaiting-day-zero", corePair };
  return { kind: "known", corePair, dayZero };
}

export async function queryLeagueReports(
  sql: postgres.Sql,
  realm: Realm,
): Promise<readonly LeagueReport[]> {
  const rows = await sql<
    {
      name: LeagueName;
      standing: LeagueStanding;
      synced: number;
      found: number;
      changedAt: Date | null;
      corePrimary: ItemId | null;
      coreSecondary: ItemId | null;
      dayZero: IsoDay | null;
      lastLeagueDay: number;
    }[]
  >`
    select l.name, l.standing, l.data_changed_at as "changedAt",
      l.core_primary as "corePrimary", l.core_secondary as "coreSecondary",
      to_char(l.day_zero, 'YYYY-MM-DD') as "dayZero",
      coalesce(l.last_day - l.day_zero, 0)::int as "lastLeagueDay",
      count(i.item_id) filter (where i.history_synced_at is not null)::int as synced,
      count(i.item_id)::int as found
    from leagues l
    left join items i on i.realm = l.realm and i.league = l.name and i.listed
    where l.realm = ${realm}
    group by l.realm, l.name
    order by l.name
  `;
  return rows.map(
    ({
      name,
      standing,
      synced,
      found,
      changedAt,
      corePrimary,
      coreSecondary,
      dayZero,
      lastLeagueDay,
    }) => ({
      league: { realm, name },
      standing,
      items: { synced, found },
      lastUpdated:
        changedAt === null ? { kind: "never" } : { kind: "at", at: changedAt },
      start: startOf(corePrimary, coreSecondary, dayZero),
      lastLeagueDay: leagueDay(lastLeagueDay),
    }),
  );
}

export async function queryLeagueProgress(
  sql: postgres.Sql,
  realm: Realm,
): Promise<readonly LeagueProgress[]> {
  const reports = await queryLeagueReports(sql, realm);
  return reports.map(({ league, standing, items, lastUpdated }) => ({
    league,
    standing,
    items,
    lastUpdated,
  }));
}
