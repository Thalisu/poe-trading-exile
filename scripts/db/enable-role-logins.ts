import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import postgres from "postgres";

const ROLE_URLS = {
  site_reader: "DATABASE_URL",
  sync_writer: "SYNC_DATABASE_URL",
} as const;

const SCRAM_ITERATIONS = 4096;

// The server receives only the SCRAM verifier, so the plaintext password never reaches a statement log or the
// dashboard's SQL history, the same guarantee as psql's \password in docs/hosting.md.
function scramVerifier(password: string): string {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, SCRAM_ITERATIONS, 32, "sha256");
  const hmac = (key: string) =>
    createHmac("sha256", salted).update(key).digest();
  const storedKey = createHash("sha256").update(hmac("Client Key")).digest();
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${salt.toString("base64")}$${storedKey.toString("base64")}:${hmac("Server Key").toString("base64")}`;
}

function required(env: NodeJS.Dict<string>, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is missing from the env file`);
  }
  return value;
}

/**
 * Gives site_reader and sync_writer login on the database of `envFile`'s MIGRATIONS_DATABASE_URL, with the passwords
 * of its DATABASE_URL and SYNC_DATABASE_URL. Throws naming the first missing variable before changing any role.
 */
export async function enableRoleLogins(envFile: string): Promise<void> {
  const env = parseEnv(readFileSync(envFile, "utf8"));
  const migrationsUrl = required(env, "MIGRATIONS_DATABASE_URL");
  const verifiers = Object.entries(ROLE_URLS).map(([role, variable]) => [
    role,
    scramVerifier(
      decodeURIComponent(new URL(required(env, variable)).password),
    ),
  ]);

  const sql = postgres(migrationsUrl);
  try {
    for (const [role, verifier] of verifiers) {
      await sql.unsafe(`alter role ${role} with login password '${verifier}'`);
      console.log(`${role}: login enabled`);
    }
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  await enableRoleLogins(process.argv[2] ?? ".env.production");
}
