import type { IsoDay, LeagueRef } from "@/lib/economy/types";
import type { LeagueStashState } from "@/lib/store/stash-contract";

/** A current League's complete Stash pass is followed by a new one at most this often, measured from its start. */
export const STASH_REFRESH_INTERVAL_MS = 36 * 60 * 60 * 1000;

export type StashTurn = {
  readonly kind: "begin" | "resume";
  readonly league: LeagueRef;
  /** The last day of an ended League, which its history counts its days back from; null for a current League. */
  readonly lastDay: IsoDay | null;
};

/**
 * The run's Stash passes, at most one per League; a League with nothing due has none. A running pass is
 * resumed and an unstarted one begun. A complete pass of a current League is followed by a new one once
 * STASH_REFRESH_INTERVAL_MS has passed since its start; a complete pass of an ended League never is. An
 * ended League with no stored last day has no turn, as its history's days could not be dated.
 */
export function stashTurns(args: {
  states: readonly LeagueStashState[];
  now: number;
}): readonly StashTurn[] {
  return args.states.flatMap(({ league, standing, pass, lastDay }) => {
    if (standing === "ended" && lastDay === null) return [];
    if (
      pass.kind === "complete" &&
      (standing === "ended" ||
        args.now - pass.startedAt.getTime() < STASH_REFRESH_INTERVAL_MS)
    ) {
      return [];
    }
    return [
      {
        kind: pass.kind === "running" ? "resume" : "begin",
        league,
        lastDay: standing === "ended" ? lastDay : null,
      },
    ];
  });
}
