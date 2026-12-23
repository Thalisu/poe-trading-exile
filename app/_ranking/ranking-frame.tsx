import type { ReactNode } from "react";
import type { Realm } from "@/lib/economy/types";
import type { RankingAnswer, Selection } from "@/lib/ranking/contract";
import type { StashAnswer } from "@/lib/ranking/stash-contract";
import type { SyncStatus } from "@/lib/sync-status/sync-status";
import { baseUnsyncedNote, LEAGUE_PICKER_ID, typeLabel } from "./format";
import { itemsOn, type PageSelection } from "./market";
import { RankByTabs, type RankByTabLink } from "./rank-by-tabs";
import { NewDataNotice, SyncStatusProvider } from "./sync-status";
import "./ranking-screen.css";

/**
 * What stands around the tables of either ranking page: the controls, the "Rank by" tabs, the notices, and the reason
 * there are no tables when there are none. `children` is the ranking itself, shown only while `answer` holds one.
 */
export function RankingFrame(props: {
  market: PageSelection["market"];
  realm: Realm;
  status: SyncStatus;
  controls: ReactNode;
  tabs: readonly RankByTabLink[];
  leagues: Selection;
  answer: RankingAnswer | StashAnswer;
  children: ReactNode;
}) {
  const { market, realm, status, controls, tabs } = props;
  const { leagues, answer, children } = props;
  const rankBy = leagues.kind === "some" ? leagues.rankBy : undefined;
  const rankByStatus =
    status.leagues.kind === "some"
      ? status.leagues.leagues.find((entry) => entry.league === rankBy)
      : undefined;

  return (
    <SyncStatusProvider
      market={market}
      realm={realm}
      shown={status.version}
      leagues={status.leagues}
    >
      {controls}
      {rankBy === undefined ? null : (
        <RankByTabs
          tabs={tabs}
          reaches={answer.kind === "ranked" ? answer.leagues : []}
          rankBy={rankBy}
        />
      )}
      <NewDataNotice />
      {status.leagues.kind === "none" ? (
        <div className="empty">
          <p className="empty-title">
            No leagues synced yet. The first sync starts within 8 hours.
          </p>
        </div>
      ) : rankByStatus?.history.kind === "waiting-for-day-zero" ? (
        <EmptyRanking
          title={`Waiting for ${rankByStatus.league}'s first day of history.`}
        />
      ) : answer.kind === "ranked" && rankBy !== undefined ? (
        <>
          {rankByStatus !== undefined &&
          itemsOn(market, rankByStatus).kind === "filling" ? (
            <p className="sync-note">
              Ranking incomplete: {rankBy} is still syncing.
            </p>
          ) : null}
          {children}
        </>
      ) : answer.kind === "none-synced" ? (
        <EmptyRanking
          title={`No ${typeLabel(answer.type)} items synced for ${answer.league} yet.`}
          note="The sync stores each league type by type, Currency first. Pick another type or league meanwhile."
        />
      ) : answer.kind === "base-unsynced" ? (
        <EmptyRanking title={baseUnsyncedNote(answer.base, answer.league)} />
      ) : (
        <div className="empty">
          <p className="empty-title">Select a league to see its ranking.</p>
          <p className="empty-note">
            Check one or more in Leagues; the first one checked is ranked, the
            rest get a chip column.
          </p>
          <button
            type="button"
            className="empty-action"
            popoverTarget={LEAGUE_PICKER_ID}
          >
            Choose leagues
          </button>
        </div>
      )}
    </SyncStatusProvider>
  );
}

/** Why the "Rank by" League has no tables, standing where they would. */
function EmptyRanking(props: { title: string; note?: string }) {
  return (
    <div
      className="empty"
      id="ranking-tables"
      role="tabpanel"
      aria-labelledby="rank-by-active"
    >
      <p className="empty-title">{props.title}</p>
      {props.note === undefined ? null : (
        <p className="empty-note">{props.note}</p>
      )}
    </div>
  );
}
