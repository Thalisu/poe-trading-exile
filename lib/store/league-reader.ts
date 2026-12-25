import postgres from "postgres";
import { queryLeagueReports } from "@/lib/store/league-reports";
import { queryRankingInputs } from "@/lib/store/ranking-inputs";
import type { SiteReader } from "@/lib/store/stash-contract";
import { queryStashInputs } from "@/lib/store/stash-inputs";

/**
 * Opens a read-only view of the store for the site. `prepare: false` because the site connects
 * through Supabase's transaction-mode pooler, which does not support prepared statements.
 */
export function connectReader(args: { databaseUrl: string }): SiteReader {
  const sql = postgres(args.databaseUrl, {
    prepare: false,
    onnotice: () => {},
  });
  return {
    leagueReports: ({ realm }) => queryLeagueReports(sql, realm),
    rankingInputs: (args) => queryRankingInputs(sql, args),
    stashInputs: (args) => queryStashInputs(sql, args),
    close: () => sql.end(),
  };
}
