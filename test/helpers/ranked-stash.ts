import { readStash } from "@/lib/ranking/stash-ranking";

/** Reads the stash ranking and its overview, throwing when the answer is not a ranking. */
export async function rankedStash(args: Parameters<typeof readStash>[0]) {
  const answer = await readStash(args);
  if (answer.kind !== "ranked")
    throw new Error(`expected a ranking, got ${answer.kind}`);
  return answer;
}
