import { z } from "zod";
import type { Clock } from "@/lib/clock";
import type { Fetch } from "@/lib/poe-ninja/client";
import { connectStore } from "@/lib/store/league-store";
import { connectStashStore } from "@/lib/store/stash-store";
import { syncRealms } from "@/lib/sync/sync-realms";
import { syncStash } from "@/lib/sync/sync-stash";

const envSchema = z.object({ DATABASE_URL: z.string().url() });

/**
 * Parses DATABASE_URL from `env`, then syncs poe1 and poe2 in two phases, each over a store of its
 * own: the Exchange sync to its end, then the Stash sync. Each store is closed whether its sync
 * resolves or rejects. Rejects with the parse error before connecting when DATABASE_URL is missing
 * or not a URL; otherwise passes a sync's rejection through. A rejected Exchange sync means no
 * stash request is made.
 */
export async function runSync(args: {
  env: Readonly<Record<string, string | undefined>>;
  fetch: Fetch;
  clock: Clock;
}): Promise<void> {
  const { DATABASE_URL } = envSchema.parse(args.env);
  const phase = {
    realms: ["poe1", "poe2"],
    fetch: args.fetch,
    clock: args.clock,
  } as const;
  const store = connectStore({ databaseUrl: DATABASE_URL });
  try {
    await syncRealms({ ...phase, store });
  } finally {
    await store.close();
  }
  const stashStore = connectStashStore({ databaseUrl: DATABASE_URL });
  try {
    await syncStash({ ...phase, store: stashStore });
  } finally {
    await stashStore.close();
  }
}
