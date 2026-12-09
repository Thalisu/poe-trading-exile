import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const localServerUrl = "postgresql://postgres:postgres@127.0.0.1:54422";

/** The local server's own `postgres` database, migrated by the Supabase CLI (`pnpm db:start`). */
const localMaintenanceDatabaseUrl = `${localServerUrl}/postgres`;

/**
 * The local unit-test database of a Stryker test runner process, `strykerWorker` being its `STRYKER_MUTATOR_WORKER`:
 * one database per worker on the local server, so concurrent runners never empty or seed each other's tables; without
 * a worker, the local Supabase CLI database started with `pnpm db:start`.
 */
export function localUnitDatabaseUrl(
  strykerWorker: string | undefined,
): string {
  if (strykerWorker === undefined) return localMaintenanceDatabaseUrl;
  return `${localServerUrl}/trading_exile_unit_${strykerWorker}`;
}

/**
 * The database the unit tests of this process use, its Stryker worker's own under Stryker (created by the Vitest
 * global setup); the unit tests empty its tables before each test.
 */
export const localSupabaseDatabaseUrl = localUnitDatabaseUrl(
  process.env.STRYKER_MUTATOR_WORKER,
);

/**
 * A database of its own on the same local server for the E2E flows and the `next dev` they drive, built from the same
 * migrations by the Playwright global setup, so a unit run truncating `localSupabaseDatabaseUrl` never wipes a flow's seeds.
 */
export const localE2eDatabaseUrl = `${localServerUrl}/trading_exile_e2e`;

const connections = new Map<string, postgres.Sql>();

/** A connection to a local database, the unit tests' one by default, for seeding it or reading back what a store wrote. */
export function localDatabase(
  url: string = localSupabaseDatabaseUrl,
): postgres.Sql {
  let connection = connections.get(url);
  if (connection === undefined) {
    connection = postgres(url, {
      max: 1,
      // postgres.js swaps a connection out after 30–60 min by default, which silently drops the session advisory locks
      // the E2E flows hold on it through `shareRealm`.
      max_lifetime: null,
      onnotice: () => {},
      // The local database runs with extra_float_digits = 0, which cuts float8 to 15 significant digits on read.
      connection: { extra_float_digits: 3 },
    });
    connections.set(url, connection);
  }
  return connection;
}

/**
 * A session logged in as `role` with `password` on the unit tests' local database, the way the site or the sync job
 * connects as its role; the caller ends it. Locally there is no pooler, so the user is the bare role name.
 */
export function localRoleSession({
  role,
  password,
}: {
  role: string;
  password: string;
}): postgres.Sql {
  const url = new URL(localSupabaseDatabaseUrl);
  return postgres({
    host: url.hostname,
    port: Number(url.port),
    database: url.pathname.slice(1),
    username: role,
    password,
    max: 1,
    onnotice: () => {},
  });
}

/** The local server's superuser: only a superuser may delete from `pg_statistic`, and `postgres` is not one. */
function asLocalSuperuser(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.username = "supabase_admin";
  return url.toString();
}

/**
 * Empties `item_history`, `items`, `leagues` and `realm_listings` and forgets the planner statistics of those tables,
 * so every test plans its queries as on a freshly migrated database, the state CI runs in, whatever earlier tests or
 * runs analyzed; a database that is not running fails as infrastructure.
 */
export async function emptyLeagueTables(): Promise<void> {
  try {
    await localDatabase()`truncate item_history, items, leagues, realm_listings cascade`;
    // TRUNCATE resets the row count estimate but keeps the column statistics, and ANALYZE on an empty table keeps them too.
    await localDatabase(asLocalSuperuser(localSupabaseDatabaseUrl))`
      delete from pg_statistic
      where starelid = any(array['item_history', 'items', 'leagues', 'realm_listings']::regclass[])
    `;
  } catch (error) {
    throw new Error(
      `Local Supabase database unreachable at ${localSupabaseDatabaseUrl} (start it with \`pnpm db:start\`): ${String(error)}`,
    );
  }
}

export async function closeLocalDatabase(): Promise<void> {
  const open = [...connections.values()];
  connections.clear();
  await Promise.all(open.map((connection) => connection.end()));
}

const migrationsDirectory = path.join(
  __dirname,
  "..",
  "..",
  "supabase",
  "migrations",
);

async function createLocalDatabase(
  server: postgres.Sql,
  name: string,
): Promise<void> {
  try {
    await server.unsafe(`create database "${name}"`);
  } catch (error) {
    // 42P04 duplicate_database; 23505 when another process creates it in the same instant.
    const code = (error as { code?: string }).code;
    if (code !== "42P04" && code !== "23505") {
      throw new Error(
        `Could not create ${name} on the local Supabase database at ${localMaintenanceDatabaseUrl} (is it running? \`pnpm db:start\`): ${String(error)}`,
      );
    }
  }
}

async function applyMigrations(url: string, name: string): Promise<void> {
  const database = postgres(url, { max: 1, onnotice: () => {} });
  try {
    // Named for its first user, the E2E database: renaming it would replay every migration on existing ones.
    await database`create table if not exists e2e_applied_migrations (name text primary key, checksum text not null)`;
    const files = (await readdir(migrationsDirectory))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of files) {
      const sql = await readFile(path.join(migrationsDirectory, file), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const [applied] = await database<
        { checksum: string }[]
      >`select checksum from e2e_applied_migrations where name = ${file}`;
      if (applied !== undefined) {
        if (applied.checksum !== checksum) {
          throw new Error(
            `Migration ${file} changed after it was applied to ${name}; drop it (\`drop database ${name}\`) and rerun`,
          );
        }
        continue;
      }
      await database.begin(async (tx) => {
        await tx.unsafe(sql);
        await tx`insert into e2e_applied_migrations (name, checksum) values (${file}, ${checksum})`;
      });
    }
  } finally {
    await database.end();
  }
}

/**
 * Runs `run` while holding the advisory lock `key` on the local server's own database, which every unit-test, Stryker
 * worker and E2E database shares, so processes on different databases still wait for each other; for what is
 * server-wide, such as roles.
 */
export async function withLocalServerLock<T>(
  key: string,
  run: () => Promise<T>,
): Promise<T> {
  const server = postgres(localMaintenanceDatabaseUrl, {
    max: 1,
    onnotice: () => {},
  });
  try {
    await server`select pg_advisory_lock(hashtext(${key}))`;
    return await run();
  } finally {
    await server.end();
  }
}

/**
 * Runs `run` on a session logged in as `site_reader`, the way the site connects, handing it that session and the URL of
 * the same login for code that opens its own connection; the caller's connections on that URL must end inside `run`.
 * The migrations create site_reader NOLOGIN and a role's own settings apply only to a session that logs in as it, never
 * to `set role`: this promotes it the way docs/hosting.md does on the hosted project, with a throwaway password, and
 * demotes it again afterwards. The role is server-wide, unlike each Stryker worker's database: the lock keeps two
 * workers from swapping its password or demoting it under each other's session.
 */
export async function asLoggedInSiteReader<T>(
  run: (session: postgres.Sql, databaseUrl: string) => Promise<T>,
): Promise<T> {
  return withLocalServerLock("site_reader login", async () => {
    const password = randomUUID();
    await localDatabase().unsafe(
      `alter role site_reader with login password '${password}'`,
    );
    const databaseUrl = new URL(localSupabaseDatabaseUrl);
    databaseUrl.username = "site_reader";
    databaseUrl.password = password;
    const session = localRoleSession({ role: "site_reader", password });
    try {
      return await run(session, databaseUrl.toString());
    } finally {
      await session.end();
      await localDatabase()`alter role site_reader with nologin password null`;
    }
  });
}

/**
 * Creates the local database at `url` when it is missing and applies every `supabase/migrations` file it has not had
 * yet; a server that is not running fails as infrastructure.
 */
export async function prepareLocalDatabase(url: string): Promise<void> {
  const name = new URL(url).pathname.slice(1);
  const server = postgres(localMaintenanceDatabaseUrl, {
    max: 1,
    onnotice: () => {},
  });
  try {
    await createLocalDatabase(server, name);
  } finally {
    await server.end();
  }
  // Server-wide: the migrations alter the cluster-wide site_reader role, and two databases migrating it at once fail
  // with "tuple concurrently updated".
  await withLocalServerLock("local database migrations", () =>
    applyMigrations(url, name),
  );
}
