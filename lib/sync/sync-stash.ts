import type { Clock } from "@/lib/clock";
import { STASH_TYPES } from "@/lib/economy/realms";
import type { Realm } from "@/lib/economy/types";
import { createPoeNinjaClient, type Fetch } from "@/lib/poe-ninja/client";
import type { StashListing, StashStore } from "@/lib/store/stash-contract";

/**
 * Gives each stored League of the Realms with a pass to do one Stash pass. A League without a pass
 * begins one: the overview of every type of the Realm's stash list is read, sent with the stored etag,
 * before the store starts the pass with its total; a League with nothing listed is left with nothing
 * written. A League with a running pass resumes it without reading any overview. Either way the history
 * of each pending item is then read and recorded against its type's currency, and the pass completed.
 * A League whose pass is complete is left alone, as is an ended League with no stored last day, whose
 * history's days could not be dated. Any failed request rejects and ends the run.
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
  for (const { league, standing, pass, lastDay } of states) {
    if (pass.kind === "complete") continue;
    if (standing === "ended" && lastDay === null) continue;
    if (pass.kind === "unstarted") {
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
    for (const { type, pricedIn, items } of await store.pendingStashItems({
      league,
    })) {
      for (const { itemId, etag } of items) {
        const history = await client.stashHistory({
          league,
          type,
          itemId,
          lastDay: standing === "ended" ? lastDay : null,
          etag,
        });
        await store.recordStashItem({
          league,
          type,
          itemId,
          answer:
            history.kind === "fresh"
              ? {
                  ...history,
                  value: history.value.map((point) => ({
                    ...point,
                    pair: pricedIn,
                  })),
                }
              : history,
          at: new Date(args.clock.now()),
        });
      }
    }
    await store.completeStashPass({ league, at: new Date(args.clock.now()) });
  }
}
