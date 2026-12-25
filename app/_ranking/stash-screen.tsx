import { systemClock } from "@/lib/clock";
import type { Realm } from "@/lib/economy/types";
import { stashHref, type AddressParams } from "@/lib/ranking/address";
import { checkedLeagues } from "@/lib/ranking/selection";
import { readStash } from "@/lib/ranking/stash-ranking";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import { siteReader } from "@/lib/store/site-reader";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { StashControlsBar } from "./controls-bar";
import { RankingFrame } from "./ranking-frame";
import { RankingWorkspace } from "./ranking-workspace";

export async function StashScreen(props: {
  realm: Realm;
  searchParams: Promise<AddressParams>;
}) {
  const reader = siteReader();
  const selection = await readStashSelection({
    reader,
    realm: props.realm,
    params: await props.searchParams,
  });
  const { query, item } = selection;
  const [answer, status] = await Promise.all([
    readStash({ reader, query, item }),
    readSyncStatus({
      reader,
      clock: systemClock,
      realm: query.realm,
      market: "stash",
    }),
  ]);

  return (
    <RankingFrame
      market="stash"
      realm={query.realm}
      status={status}
      controls={<StashControlsBar selection={selection} />}
      tabs={checkedLeagues(selection).map((league) => ({
        league,
        href: stashHref({ selection, change: { kind: "rank-by", league } }),
      }))}
      leagues={query.leagues}
      answer={answer}
    >
      {answer.kind === "ranked" ? (
        <RankingWorkspace
          page={{ market: "stash", selection }}
          risers={answer.risers}
          fallers={answer.fallers}
          reaches={answer.leagues}
          comparison={
            answer.overview.kind === "compared" ? answer.overview : null
          }
        />
      ) : null}
    </RankingFrame>
  );
}
