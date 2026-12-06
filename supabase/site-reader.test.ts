// @vitest-environment node
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeEach, expect, test } from "vitest";
import { connectStore } from "@/lib/store/league-store";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localRoleSession,
  localSupabaseDatabaseUrl,
  withLocalServerLock,
} from "@/test/helpers/local-database";
import { storedRowCounts, storedTableRows } from "@/test/helpers/stored-rows";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";

const STORE_TABLES = [
  "leagues",
  "items",
  "item_history",
  "realm_listings",
  "type_cursors",
] as const;

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

async function rowCountsAsSiteReader(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await localDatabase().begin(async (transaction) => {
    await transaction`set local role site_reader`;
    for (const table of STORE_TABLES) {
      const [row] = await transaction<
        { count: number }[]
      >`select count(*)::int as count from ${transaction(table)}`;
      counts[table] = row.count;
    }
  });
  return counts;
}

async function syncBothRealmsIntoLocalStore(): Promise<void> {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
  } finally {
    await store.close();
  }
}

async function errorCodeAsSiteReader(statement: string): Promise<string> {
  try {
    await localDatabase().begin(async (transaction) => {
      await transaction`set local role site_reader`;
      await transaction.unsafe(statement);
    });
  } catch (error) {
    if (error instanceof postgres.PostgresError) return error.code;
    throw error;
  }
  return "accepted";
}

// A role's own settings apply only to a session that logs in as that role, never to `set role`. The migrations create
// site_reader NOLOGIN; this promotes it the way docs/hosting.md does on the hosted project, with a throwaway password,
// and demotes it again afterwards.
// The role is server-wide, unlike each Stryker worker's database: the lock keeps two workers from swapping its password
// or demoting it under each other's session.
async function asLoggedInSiteReader<T>(
  run: (session: postgres.Sql) => Promise<T>,
): Promise<T> {
  return withLocalServerLock("site_reader login", async () => {
    const password = randomUUID();
    await localDatabase().unsafe(
      `alter role site_reader with login password '${password}'`,
    );
    const session = localRoleSession({ role: "site_reader", password });
    try {
      return await run(session);
    } finally {
      await session.end();
      await localDatabase()`alter role site_reader with nologin password null`;
    }
  });
}

test("the site_reader role reads every row of the leagues, items, item history and sync progress tables", async () => {
  await syncBothRealmsIntoLocalStore();

  const stored = await storedRowCounts(STORE_TABLES);
  for (const table of STORE_TABLES)
    expect(stored[table], table).toBeGreaterThan(0);

  expect(await rowCountsAsSiteReader()).toEqual(stored);
});

test("the site_reader role is refused every insert, update and delete on the store's tables", async () => {
  await syncBothRealmsIntoLocalStore();
  const before = await storedTableRows(STORE_TABLES);
  for (const table of STORE_TABLES)
    expect(before[table].length, table).toBeGreaterThan(0);

  const outcomes: Record<string, string> = {};
  const refusals: Record<string, string> = {};
  for (const table of STORE_TABLES) {
    const writes = {
      insert: `insert into ${table} select * from ${table} limit 1`,
      update: `update ${table} set realm = realm`,
      delete: `delete from ${table}`,
    };
    for (const [kind, statement] of Object.entries(writes)) {
      outcomes[`${kind} ${table}`] = await errorCodeAsSiteReader(statement);
      refusals[`${kind} ${table}`] = "42501";
    }
  }

  expect(outcomes).toEqual(refusals);
  expect(await storedTableRows(STORE_TABLES)).toEqual(before);
});

test("a session logged in as site_reader runs every statement under a 10 second statement_timeout", async () => {
  const timeout = await asLoggedInSiteReader(
    (session) =>
      session<{ statement_timeout: string }[]>`show statement_timeout`,
  );

  expect(timeout).toEqual([{ statement_timeout: "10s" }]);
});
