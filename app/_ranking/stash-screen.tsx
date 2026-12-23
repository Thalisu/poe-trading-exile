import { systemClock } from "@/lib/clock";
import type { Realm } from "@/lib/economy/types";
import type { AddressParams } from "@/lib/ranking/address";
import { readStashSelection } from "@/lib/ranking/stash-selection";
import { siteReader } from "@/lib/store/site-reader";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { StashControlsBar } from "./controls-bar";
import { SyncStatusProvider } from "./sync-status";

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
  const { realm } = selection.query;
  const status = await readSyncStatus({ reader, clock: systemClock, realm });

  return (
    <SyncStatusProvider
      realm={realm}
      shown={status.version}
      leagues={status.leagues}
    >
      <StashControlsBar selection={selection} />
    </SyncStatusProvider>
  );
}
