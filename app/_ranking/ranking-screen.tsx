import { readComparison } from "@/lib/ranking/comparison";
import type { ItemId, Realm } from "@/lib/economy/types";
import type { ComparisonAnswer, RankingAnswer } from "@/lib/ranking/contract";
import { readRanking } from "@/lib/ranking/ranking";
import type { AddressParams } from "@/lib/ranking/address";
import { checkedLeagues, readSelection } from "@/lib/ranking/selection";
import { systemClock } from "@/lib/clock";
import { siteReader } from "@/lib/store/site-reader";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { ControlsBar } from "./controls-bar";
import { baseUnsyncedNote, LEAGUE_PICKER_ID, typeLabel } from "./format";
import { RankByTabs } from "./rank-by-tabs";
import type { Compared } from "./overview-panel";
import { RankingWorkspace } from "./ranking-workspace";
import { NewDataNotice, SyncStatusProvider } from "./sync-status";
import "./ranking-screen.css";

export async function RankingScreen(props: {
  realm: Realm;
  searchParams: Promise<AddressParams>;
}) {
  const reader = siteReader();
  const selection = await readSelection({
    reader,
    realm: props.realm,
    params: await props.searchParams,
  });
  const { query } = selection;
  const selected = checkedLeagues(selection);
  const [answer, status] = await Promise.all([
    readRanking({ reader, query }),
    readSyncStatus({ reader, clock: systemClock, realm: query.realm }),
  ]);
  const comparison = await compareOpenItem({
    answer,
    item: selection.item,
    read: (item) => readComparison({ reader, query, item }),
  });

  const rankBy =
    query.leagues.kind === "some" ? query.leagues.rankBy : undefined;
  const rankByStatus =
    status.leagues.kind === "some"
      ? status.leagues.leagues.find((entry) => entry.league === rankBy)
      : undefined;

  return (
    <SyncStatusProvider
      realm={query.realm}
      shown={status.version}
      leagues={status.leagues}
    >
      <ControlsBar selection={selection} />
      {query.leagues.kind === "some" ? (
        <RankByTabs
          selection={selection}
          leagues={selected}
          reaches={answer.kind === "ranked" ? answer.leagues : []}
          rankBy={query.leagues.rankBy}
        />
      ) : null}
      <NewDataNotice />
      {status.leagues.kind === "none" ? (
        <div className="empty">
          <p className="empty-title">
            No leagues synced yet. The first sync starts within 8 hours.
          </p>
        </div>
      ) : rankByStatus?.history.kind === "waiting-for-day-zero" ? (
        <div
          className="empty"
          id="ranking-tables"
          role="tabpanel"
          aria-labelledby="rank-by-active"
        >
          <p className="empty-title">{`Waiting for ${rankByStatus.league}'s first day of history.`}</p>
        </div>
      ) : answer.kind === "ranked" && query.leagues.kind === "some" ? (
        <>
          {rankByStatus?.items.kind === "filling" ? (
            <p className="sync-note">
              Ranking incomplete: {query.leagues.rankBy} is still syncing.
            </p>
          ) : null}
          <RankingWorkspace
            selection={selection}
            risers={answer.risers}
            fallers={answer.fallers}
            reaches={answer.leagues}
            comparison={comparison}
          />
        </>
      ) : answer.kind === "none-synced" ? (
        <div
          className="empty"
          id="ranking-tables"
          role="tabpanel"
          aria-labelledby="rank-by-active"
        >
          <p className="empty-title">
            No {typeLabel(answer.type)} items synced for {answer.league} yet.
          </p>
          <p className="empty-note">
            The sync stores each league type by type, Currency first. Pick
            another type or league meanwhile.
          </p>
        </div>
      ) : answer.kind === "base-unsynced" ? (
        <div
          className="empty"
          id="ranking-tables"
          role="tabpanel"
          aria-labelledby="rank-by-active"
        >
          <p className="empty-title">
            {baseUnsyncedNote(answer.base, answer.league)}
          </p>
        </div>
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

/** The overview of the address's item, only while that item is a visible row of the ranking; otherwise the panel stays closed. */
async function compareOpenItem(args: {
  answer: RankingAnswer;
  item: ItemId | undefined;
  read: (item: ItemId) => Promise<ComparisonAnswer>;
}): Promise<Compared | null> {
  const { answer, item, read } = args;
  if (item === undefined || answer.kind !== "ranked") return null;
  const visible = [...answer.risers, ...answer.fallers].some(
    (row) => row.item.itemId === item,
  );
  if (!visible) return null;
  const comparison = await read(item);
  return comparison.kind === "compared" ? comparison : null;
}
