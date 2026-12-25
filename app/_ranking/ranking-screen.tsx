import { readComparison } from "@/lib/ranking/comparison";
import type { ItemId, Realm } from "@/lib/economy/types";
import type { ComparisonAnswer, RankingAnswer } from "@/lib/ranking/contract";
import { readRanking } from "@/lib/ranking/ranking";
import { selectionHref, type AddressParams } from "@/lib/ranking/address";
import { checkedLeagues, readSelection } from "@/lib/ranking/selection";
import { systemClock } from "@/lib/clock";
import { siteReader } from "@/lib/store/site-reader";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { ControlsBar } from "./controls-bar";
import type { AnyComparison } from "./market";
import { RankingFrame } from "./ranking-frame";
import { RankingWorkspace } from "./ranking-workspace";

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
  const [answer, status] = await Promise.all([
    readRanking({ reader, query }),
    readSyncStatus({
      reader,
      clock: systemClock,
      realm: query.realm,
      market: "exchange",
    }),
  ]);
  const comparison = await compareOpenItem({
    answer,
    item: selection.item,
    read: (item) => readComparison({ reader, query, item }),
  });

  return (
    <RankingFrame
      market="exchange"
      realm={query.realm}
      status={status}
      controls={<ControlsBar selection={selection} />}
      tabs={checkedLeagues(selection).map((league) => ({
        league,
        href: selectionHref({ selection, change: { kind: "rank-by", league } }),
      }))}
      leagues={query.leagues}
      answer={answer}
    >
      {answer.kind === "ranked" ? (
        <RankingWorkspace
          page={{ market: "exchange", selection }}
          risers={answer.risers}
          fallers={answer.fallers}
          reaches={answer.leagues}
          comparison={comparison}
        />
      ) : null}
    </RankingFrame>
  );
}

/** The overview of the address's item, only while that item is a visible row of the ranking; otherwise the panel stays closed. */
async function compareOpenItem(args: {
  answer: RankingAnswer;
  item: ItemId | undefined;
  read: (item: ItemId) => Promise<ComparisonAnswer>;
}): Promise<AnyComparison | null> {
  const { answer, item, read } = args;
  if (item === undefined || answer.kind !== "ranked") return null;
  const visible = [...answer.risers, ...answer.fallers].some(
    (row) => row.item.itemId === item,
  );
  if (!visible) return null;
  const comparison = await read(item);
  return comparison.kind === "compared" ? comparison : null;
}
