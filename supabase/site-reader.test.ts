// @vitest-environment node
import postgres from "postgres";
import { afterAll, beforeEach, expect, test } from "vitest";
import { connectStore } from "@/lib/store/league-store";
import {
  asLoggedInSiteReader,
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedRowCounts, storedTableRows } from "@/test/helpers/stored-rows";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";

const STORE_TABLES = [
  "leagues",
  "items",
  "item_history",
  "realm_listings",
  "type_cursors",
  "currencies",
] as const;

/** A column of each table without a `realm`, for an update that is valid but for the role's missing grant. */
const UPDATABLE_COLUMN: Partial<Record<(typeof STORE_TABLES)[number], string>> =
  { item_history: "days", currencies: "item_id" };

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
    const column = UPDATABLE_COLUMN[table] ?? "realm";
    const writes = {
      insert: `insert into ${table} overriding system value select * from ${table} limit 1`,
      update: `update ${table} set ${column} = ${column}`,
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
