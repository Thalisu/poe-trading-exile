import { expect } from "vitest";
import {
  syncStatusAnswerSchema,
  syncStatusPath,
  type DataVersion,
} from "@/lib/sync-status/contract";
import { respondSyncStatus } from "@/lib/sync-status/sync-status";
import { connectReader } from "@/lib/store/league-reader";
import { type Realm } from "@/test/factories/poe-ninja";
import { type FakeClock } from "@/test/mocks/clock";

export async function pollSyncStatus({
  reader,
  clock,
  realm,
  market = "exchange",
  shown,
}: {
  reader: ReturnType<typeof connectReader>;
  clock: FakeClock;
  realm: Realm;
  market?: "exchange" | "stash";
  shown: DataVersion;
}) {
  const response = await respondSyncStatus({
    request: new Request(
      new URL(syncStatusPath({ realm, market, shown }), "http://localhost"),
    ),
    reader,
    clock,
  });
  expect(response.status).toBe(200);
  return syncStatusAnswerSchema.parse(await response.json());
}
