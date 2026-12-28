import type postgres from "postgres";
import type { ItemId } from "@/lib/economy/types";

/** Stores each of `pairs` not stored yet, so a history written after it in `tx` can name its currency by id. */
export async function recordCurrencies(
  tx: postgres.TransactionSql,
  pairs: readonly ItemId[],
): Promise<void> {
  // `on conflict` alone would spend a smallint id per pair on every call, even when it inserts nothing; it is only for
  // another run storing the same currency at once, which `not exists` cannot see.
  await tx`
    insert into currencies (item_id)
    select distinct pair from unnest(${[...pairs]}::text[]) as t(pair)
    where not exists (select 1 from currencies c where c.item_id = t.pair)
    on conflict (item_id) do nothing
  `;
}
