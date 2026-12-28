# Rollout of the history arrays

One-off plan for taking `20261228140000_stash_history_arrays.sql` and `20261228150000_item_history_arrays.sql` (ADR 0016)
to the hosted project, whose disk is too full to take them as they stand. `20261228160000_history_autovacuum.sql`
ships in the same Release and only changes a setting of the two new tables. Steps 1 and 2 were done on 2026-12-28. Delete this file once it is done.

Rehearsed on 2026-12-28 on a local copy of production, with production's `work_mem`: 42 s, 229 MB of WAL, and
at most 1.13 GB of database plus temporary files after step 2.

The Stash page has no usable index from step 2 until the release finishes, so it will be slow or fail. The Exchange page fails
only between the migration and the end of the deploy in step 4.

1. **Stop the sync** and check that no run is in progress. The old code cannot write without the primary key.

   ```
   gh workflow disable sync.yml
   gh run list --workflow sync.yml --limit 3
   ```

2. **Free the disk** in the SQL Editor of the dashboard. The index is 728 MB, holds nothing the table does not, and
   dropping it returns the space at once. Run both lines together: the editor sends them as one transaction, which
   `set session characteristics` would leave read-only.

   ```sql
   set transaction read write;
   alter table public.stash_item_history drop constraint stash_item_history_pkey;
   ```

3. **Prepare the release**: merge to `development`, then open the pull request to `production` and wait for its checks,
   without merging it.

4. **Allow writes and release.** On 2026-12-28 the project stayed read-only after step 2, at about half of its disk. The
   Management API lifts the mode for 15 minutes; it takes an access token of the account and answers `201`.

   ```
   curl -X POST -H "Authorization: Bearer <token>" \
     https://api.supabase.com/v1/projects/<project-ref>/readonly/temporary-disable
   ```

   Go on only when a new SQL Editor tab answers `off` to `show default_transaction_read_only;`, then merge to
   `production` at once. The `migrate` workflow converts both tables and then deploys the site. Each migration is one
   transaction and compares the number of days before it drops the old table: on an error that migration changes nothing,
   and the workflow can be run again, after lifting the mode again if the 15 minutes are over.

5. **Check** the result. On the data of 2026-12-28 it is 117070 rows and 7179510 days for the Stash, 13413
   rows and 992321 days for the Exchange.

   ```sql
   select 'stash' as history, count(*) as rows, sum(cardinality(days)) as days,
     pg_size_pretty(pg_total_relation_size('stash_item_history')) as size
   from stash_item_history
   union all
   select 'exchange', count(*), sum(cardinality(days)), pg_size_pretty(pg_total_relation_size('item_history'))
   from item_history;
   ```

   Open the Stash page of an ended League as well.

6. **Restart the sync** once the mode is still `off` after the 15 minutes, and follow the first run.

   ```
   gh workflow enable sync.yml
   gh workflow run sync.yml
   ```

## Going back

- Before step 4, restore the index. It needs the 728 MB again, so the project will probably return to read-only mode:
  `alter table public.stash_item_history add primary key (realm, league, type, item_id, pair, day);`
- After step 4, the old code cannot read the new tables: fix forward. The rows as they were on 2026-12-28 are in the
  local, uncommitted `supabase/seed/prod.sql`, in the old table format.
