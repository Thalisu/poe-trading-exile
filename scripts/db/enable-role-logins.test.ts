// @vitest-environment node
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import {
  closeLocalDatabase,
  localDatabase,
  localRoleSession,
  localSupabaseDatabaseUrl,
  withLocalServerLock,
} from "@/test/helpers/local-database";
import { scratchDir } from "@/test/helpers/scratch-dir";
import { enableRoleLogins } from "./enable-role-logins";

afterAll(async () => {
  await closeLocalDatabase();
});

type ScriptRun = { exitCode: number; output: string };

const runEnableRoleLogins = async (envFile: string): Promise<ScriptRun> => {
  try {
    await enableRoleLogins(envFile);
    return { exitCode: 0, output: "" };
  } catch (error) {
    return { exitCode: 1, output: String(error) };
  }
};

const pooledRoleUrl = (role: string, password: string): string => {
  const url = new URL(localSupabaseDatabaseUrl);
  url.username = `${role}.localprojectref`;
  url.password = password;
  return url.toString();
};

async function loggedInUser(role: string, password: string): Promise<string> {
  const session = localRoleSession({ role, password });
  try {
    const [row] = await session<
      { current_user: string }[]
    >`select current_user`;
    return row.current_user;
  } catch (error) {
    return `login refused: ${String(error)}`;
  } finally {
    await session.end();
  }
}

// Roles are server-wide: both locks keep other test files and Stryker workers from changing or demoting these roles
// under this test, and both roles go back to the NOLOGIN, passwordless state the migrations leave them in.
const withSiteReaderAndSyncWriterLogins = <T>(run: () => Promise<T>) =>
  withLocalServerLock("site_reader login", () =>
    withLocalServerLock("sync_writer login", async () => {
      try {
        return await run();
      } finally {
        await localDatabase()`alter role site_reader with nologin password null`;
        await localDatabase()`alter role sync_writer with nologin password null`;
      }
    }),
  );

test("gives site_reader and sync_writer login with the passwords of the env file's DATABASE_URL and SYNC_DATABASE_URL", async () => {
  const siteReaderPassword = randomBytes(16).toString("hex");
  const syncWriterPassword = randomBytes(16).toString("hex");
  const envFile = join(scratchDir("enable-role-logins-"), ".env.hosted");
  writeFileSync(
    envFile,
    [
      `MIGRATIONS_DATABASE_URL=${localSupabaseDatabaseUrl}`,
      `DATABASE_URL=${pooledRoleUrl("site_reader", siteReaderPassword)}`,
      `SYNC_DATABASE_URL=${pooledRoleUrl("sync_writer", syncWriterPassword)}`,
      "",
    ].join("\n"),
  );

  const { run, logins } = await withSiteReaderAndSyncWriterLogins(async () => {
    const run = await runEnableRoleLogins(envFile);
    return {
      run,
      logins: {
        site_reader: await loggedInUser("site_reader", siteReaderPassword),
        sync_writer: await loggedInUser("sync_writer", syncWriterPassword),
      },
    };
  });

  expect(logins, run.output).toEqual({
    site_reader: "site_reader",
    sync_writer: "sync_writer",
  });
});

test("changes no role and names SYNC_DATABASE_URL when the env file lacks it", async () => {
  const siteReaderPassword = randomBytes(16).toString("hex");
  const envFile = join(scratchDir("enable-role-logins-"), ".env.hosted");
  writeFileSync(
    envFile,
    [
      `MIGRATIONS_DATABASE_URL=${localSupabaseDatabaseUrl}`,
      `DATABASE_URL=${pooledRoleUrl("site_reader", siteReaderPassword)}`,
      "",
    ].join("\n"),
  );

  const { run, siteReaderLogin } = await withSiteReaderAndSyncWriterLogins(
    async () => {
      const run = await runEnableRoleLogins(envFile);
      return {
        run,
        siteReaderLogin: await loggedInUser("site_reader", siteReaderPassword),
      };
    },
  );

  expect(run.exitCode, run.output).not.toBe(0);
  expect(run.output).toContain("SYNC_DATABASE_URL");
  expect(siteReaderLogin).toMatch(/^login refused/);
});

test("changes no role and names MIGRATIONS_DATABASE_URL when the env file sets it empty", async () => {
  const siteReaderPassword = randomBytes(16).toString("hex");
  const syncWriterPassword = randomBytes(16).toString("hex");
  const envFile = join(scratchDir("enable-role-logins-"), ".env.hosted");
  writeFileSync(
    envFile,
    [
      "MIGRATIONS_DATABASE_URL=",
      `DATABASE_URL=${pooledRoleUrl("site_reader", siteReaderPassword)}`,
      `SYNC_DATABASE_URL=${pooledRoleUrl("sync_writer", syncWriterPassword)}`,
      "",
    ].join("\n"),
  );

  const { run, siteReaderLogin } = await withSiteReaderAndSyncWriterLogins(
    async () => {
      const run = await runEnableRoleLogins(envFile);
      return {
        run,
        siteReaderLogin: await loggedInUser("site_reader", siteReaderPassword),
      };
    },
  );

  expect(run.exitCode, run.output).not.toBe(0);
  expect(run.output).toContain("MIGRATIONS_DATABASE_URL");
  expect(siteReaderLogin).toMatch(/^login refused/);
});
