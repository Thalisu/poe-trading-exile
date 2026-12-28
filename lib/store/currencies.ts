import type postgres from "postgres";
import type { ItemId } from "@/lib/economy/types";

/** Stores each of `pairs` not stored yet, so a history written after it in `tx` can name its currency by id. */
export async function recordCurrencies(
  tx: postgres.TransactionSql,
  pairs: readonly ItemId[],
): Promise<void> {
  // Not `on conflict do nothing`, which spends a smallint id on every call even when it inserts nothing.
  await tx`
    insert into currencies (item_id)
    select distinct pair from unnest(${[...pairs]}::text[]) as t(pair)
    where not exists (select 1 from currencies c where c.item_id = t.pair)
  `;
}
