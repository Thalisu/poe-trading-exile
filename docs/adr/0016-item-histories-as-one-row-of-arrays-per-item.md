# An item's history is one row of parallel arrays, keyed by a numeric id

This amends ADR 0002 and ADR 0012.

The store kept one row per item, currency and day, keyed by text columns. By 2026-12-28 the **Stash items** alone were 7.2 million rows and 1.35 GB for 16 bytes of data each: the text key was written once in the row and again in the primary key index. It filled the 2 GB disk of the free Supabase plan, which put the database in read-only mode and failed the sync, with the ended PoE 2 **Leagues** still to read. We therefore store days as parallel arrays: one row per **Stash item** in `stash_item_history`, and one per **Exchange item** and currency in `item_history`, keyed by a numeric `id` of the item and naming currencies by a `smallint` from `currencies`. On a copy of the production data the two tables went from 1,015 MB to 128 MB and from 188 MB to 17 MB, and the whole database from 1,253 MB to 198 MB, holding the same days. Numeric ids with a row per day were rejected because they only bring the **Stash item** history to 567 MB, dropping the history of ended **Leagues** because comparing **Leagues** is the core of the product, and the paid plan because the site must stay free to host (ADR 0004). A second free project for the **Stash items** was rejected because one database now fits the 500 MB quota, while the Stash ranking reads the **League**, its **Day 0** and its rates from the Exchange data in the same statement; this is reopened if the database nears that quota again.

## Consequences

- Recording an item rewrites its whole row, so the store merges the answer with the days already stored and skips the write when nothing changed.
- The merge reads the row it then overwrites, so recording locks the item first: two runs at once would otherwise lose each other's days.
- Every rewrite leaves the old row dead, so autovacuum runs on both tables at 5% of dead rows instead of 20%.
- No primary key holds the day any more: check constraints refuse arrays of different lengths and days that are not strictly ascending.
- A query for one day across items has to open every item's arrays; the site only reads histories from **Day 0** on. The Stash ranking slices the arrays to the Window and sends them whole, because unnesting them into a value per day took two to three times as long.
- A new day of a stored **Exchange item** is an update, so the trigger that keeps `leagues.last_day` fires on update as well as on insert.
