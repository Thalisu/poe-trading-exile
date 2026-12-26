# Hosting

The site runs on Vercel, the store on Supabase Postgres, and the sync worker as the scheduled
GitHub Actions workflow `.github/workflows/sync.yml` (ADR 0004, ADR 0006). Schema migrations are
applied by `.github/workflows/migrate.yml` on every push to `production`, which then deploys the
site to Vercel's production: `vercel.json` turns off Vercel's Git deployment of `production`.

This file holds no password, and none belongs here. Every password lives in exactly one
connection URL, in the store that uses it.

## Credentials

Supabase's direct database host is IPv6-only on a free project, so every runtime connects through
Supabase's connection pooler (Supavisor). Its user name is `<role>.<project-ref>`.

| Secret / variable         | Postgres role                                    | Pooler mode, port | Kept in                                                                                      | Read by                                                         |
| ------------------------- | ------------------------------------------------ | ----------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `SYNC_DATABASE_URL`       | `sync_writer` (user `sync_writer.<project-ref>`) | session, 5432     | Actions repository secret                                                                    | the `sync` job of `sync.yml`, as `DATABASE_URL` for `pnpm sync` |
| `MIGRATIONS_DATABASE_URL` | `postgres` (user `postgres.<project-ref>`)       | session, 5432     | Actions secret of the `production` environment, whose deployment branch rule is `production` | the `migrate` job of `migrate.yml`                              |
| `DATABASE_URL`            | `site_reader` (user `site_reader.<project-ref>`) | transaction, 6543 | Vercel environment                                                                           | the site                                                        |

- `sync_writer` reads and writes the store's tables and deletes nothing.
- `site_reader` reads the store's tables and is refused every insert, update and delete, so a
  leaked site credential cannot rewrite or erase the Item history.
- `postgres` owns the schema and is used for migrations alone.

The store runs every query without a named prepared statement, so the same code works behind the
transaction pooler (the site), the session pooler (the worker) and the local database.

## Production deployment

The `migrate` job deploys the site with the Vercel CLI once the migrations are applied, so a Release
reaches production only through it. It reads three secrets, each kept as an Actions secret of the
`production` environment:

| Secret              | What it holds                     | Where to get it                                                        |
| ------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `VERCEL_TOKEN`      | a Vercel access token             | Vercel's **Account Settings → Tokens**, scoped to the project's team   |
| `VERCEL_ORG_ID`     | the id of the team or the account | `orgId` in `.vercel/project.json`, written by `npx vercel@69.5.1 link` |
| `VERCEL_PROJECT_ID` | the id of the Vercel project      | `projectId` in the same file                                           |

`.vercel/` is gitignored. Store each value with `gh secret set <name> --env production`, which
prompts for it, so it never reaches the shell history. When the token expires or is revoked, make a
new one and replace `VERCEL_TOKEN`.

## One-time setup

The migrations create `sync_writer` and `site_reader` as NOLOGIN roles with no password, so the
local test database built from the same migrations needs no secret. On the hosted project, give
each role a login and a password once.

When the three connection URLs below are already in a local `.env.production`, one command does
steps 1 and 2 with the passwords those URLs carry:

```
pnpm db:enable-role-logins            # reads .env.production; pass another path to override
```

It connects with `MIGRATIONS_DATABASE_URL`, takes the `site_reader` password from `DATABASE_URL`
and the `sync_writer` one from `SYNC_DATABASE_URL`, and sends the server only their SCRAM
verifiers. It checks every variable before connecting, so a missing one changes no role.

By hand:

1. Connect with psql to the session pooler (port 5432) as `postgres.<project-ref>`.
2. Run:

   ```
   alter role sync_writer with login;
   \password sync_writer
   alter role site_reader with login;
   \password site_reader
   ```

   psql's `\password` prompts for the password and sends only its SCRAM verifier, so the plaintext
   never reaches the server, a migration, the shell history or a log.

3. Put each password into its one connection URL, in the store the table above names:
   - `SYNC_DATABASE_URL`: `postgresql://sync_writer.<project-ref>:<password>@<pooler-host>:5432/postgres`,
     as an Actions repository secret.
   - `MIGRATIONS_DATABASE_URL`: `postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres`,
     as a secret of the `production` environment.
   - `DATABASE_URL`: `postgresql://site_reader.<project-ref>:<password>@<pooler-host>:6543/postgres`,
     in Vercel's environment.

## Rotation

Rotate one role at a time, in this order:

1. Connect with psql as `postgres` and run `\password <role>` with the new password. From this
   moment the old URL stops working.
2. Replace the one URL that holds that role's password, in the store the table above names.

A sync run that starts between the two steps fails and the next scheduled run resumes where it
stopped. Rotate the `postgres` password from the Supabase dashboard, then replace
`MIGRATIONS_DATABASE_URL`.
