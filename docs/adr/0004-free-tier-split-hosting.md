# The site runs on Vercel, the store on Supabase Postgres, and the sync worker as a scheduled GitHub Actions job

Amended by ADR 0006: the scheduled sync runs the code of the production branch

The site must be public and free to host, and no free platform gives one long-lived process with a persistent disk that is also reliable to sign up for. We therefore split it in three: the Next.js site runs on Vercel and only reads the store; the **Item history** store of ADR 0002 is a Supabase Postgres database; and the sync worker of ADR 0003 runs as a GitHub Actions workflow scheduled every 4 hours, which is free without a minute quota because the repository is public. A free always-on VM (Oracle Cloud) running a local database and a resident worker was rejected: it ties the site to one machine and an account that may be refused, while the split costs a hosted database and a job that must stop and resume.

## Consequences

- The worker stays serial: the sync workflow belongs to one `concurrency` group without `cancel-in-progress`, so a backfill longer than 4 hours makes the next scheduled run wait instead of running beside it.
- A run can be killed by the job timeout or a long back off, so the sync cursor per league and type lives in Postgres and the next run resumes from it; the upsert keys make a repeated request harmless.
- Live sync progress and the "Show new data" notice come from the page polling a route handler that reads the store; a serverless host keeps no open connection.
- The worker writes with a write role kept as a GitHub secret; the site reads with a read-only role kept in Vercel's environment, through Supabase's connection pooler.
- GitHub disables scheduled workflows of a public repository after 60 days without activity, so the workflow keeps itself alive through the API; Supabase pauses a free project after 7 idle days, which the sync's writes prevent.
- Schema changes are Supabase CLI migrations, and tests run against a local Postgres started by the Supabase CLI, so local and hosted databases run the same engine version.
