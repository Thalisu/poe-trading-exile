// @vitest-environment node
import type postgres from "postgres";
import { afterAll, beforeEach, expect, test } from "vitest";
import { leagueDay } from "@/lib/economy/types";
import {
  detailsSchema,
  indexStateSchema,
  overviewSchema,
} from "@/lib/poe-ninja/schemas";
import { connectStore } from "@/lib/store/league-store";
import { indexStateLeague, leagueEconomy } from "@/test/factories/poe-ninja";
import { pricedDay } from "@/test/factories/priced-day";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

const BLOCKED_DEADLINE_MS = 10_000;

/** Resolves once `count` backends named `applicationName` wait for a lock, whatever they wait for. */
async function untilBlocked(
  tx: postgres.TransactionSql,
  { applicationName, count }: { applicationName: string; count: number },
): Promise<void> {
  const deadline = performance.now() + BLOCKED_DEADLINE_MS;
  for (;;) {
    // A transaction keeps the first pg_stat_activity it reads until that snapshot is cleared.
    await tx`select pg_stat_clear_snapshot()`;
    const [{ blocked }] = await tx<{ blocked: number }[]>`
      select count(*)::int as blocked from pg_stat_activity
      where datname = current_database() and application_name = ${applicationName}
        and cardinality(pg_blocking_pids(pid)) > 0
    `;
    if (blocked === count) return;
    if (performance.now() > deadline)
      throw new Error(
        `expected ${count} blocked recorders, still ${blocked} after ${BLOCKED_DEADLINE_MS} ms`,
      );
  }
}

/** What poe.ninja answers for Orb of Alchemy when it serves `day` alone, at `rate`. */
function answerFor(day: string, rate: number) {
  const { Currency } = leagueEconomy("poe1", ["Currency"], {
    firstDay: day,
    dailyRatesByItem: { alch: [rate] },
  });
  return {
    kind: "fresh",
    value: detailsSchema.parse(Currency.details["orb-of-alchemy"]),
    etag: null,
  } as const;
}

test("two sync runs recording the same Exchange item at the same time, each with a day the other lacks, store the days of both", async () => {
  const realm = "poe1";
  const type = "Currency";
  const at = new Date("2026-12-05T12:00:00Z");
  const {
    economyLeagues: [{ name }],
  } = indexStateSchema.parse({
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
  });
  const league = { realm, name } as const;
  const overview = overviewSchema.parse(
    leagueEconomy(realm, [type])[type].overview,
  );
  const [{ itemId }] = overview.items;

  // A name only these recorders carry, so another client's blocked backends are never counted.
  const applicationName = `concurrent-recording-${process.pid}-${Date.now()}`;
  const databaseUrl = new URL(localSupabaseDatabaseUrl);
  databaseUrl.searchParams.set("application_name", applicationName);
  const firstRun = connectStore({ databaseUrl: databaseUrl.toString() });
  const secondRun = connectStore({ databaseUrl: databaseUrl.toString() });

  try {
    await firstRun.recordListing({
      realm,
      leagues: [{ name, standing: "current" }],
      etag: null,
    });
    await firstRun.recordOverview({
      league,
      type,
      answer: { kind: "fresh", value: overview, etag: null },
    });
    await firstRun.recordDayZero({
      league,
      corePair: overview.corePair,
      dayZero: pricedDay("2026-12-01"),
    });
    await firstRun.recordItem({
      league,
      type,
      itemId,
      answer: answerFor("2026-12-01", 10),
      at,
    });

    const recordings: Promise<void>[] = [];
    try {
      await localDatabase().begin(async (tx) => {
        // recordItem updates the type's cursor last, so holding it stops the first run with its history written but
        // uncommitted, and the second run then meets that uncommitted write.
        const held = await tx`
          select 1 from type_cursors
          where realm = ${realm} and league = ${name} and type = ${type}
          for update
        `;
        if (held.length !== 1)
          throw new Error("expected the type to have a cursor to hold");
        recordings.push(
          firstRun.recordItem({
            league,
            type,
            itemId,
            answer: answerFor("2026-12-02", 20),
            at,
          }),
        );
        await untilBlocked(tx, { applicationName, count: 1 });
        recordings.push(
          secondRun.recordItem({
            league,
            type,
            itemId,
            answer: answerFor("2026-12-03", 30),
            at,
          }),
        );
        await untilBlocked(tx, { applicationName, count: 2 });
      });
    } finally {
      await Promise.all(recordings);
    }

    const inputs = await firstRun.rankingInputs({
      league,
      type,
      throughDay: leagueDay(2),
      base: overview.corePair.primary,
    });
    if (inputs.kind !== "read")
      throw new Error(`expected ${name} to read, got ${inputs.kind}`);
    const item = inputs.items.find((ranked) => ranked.itemId === itemId);
    expect(item?.points.map(({ day, rate }) => ({ day, rate }))).toEqual([
      { day: "2026-12-01", rate: 10 },
      { day: "2026-12-02", rate: 20 },
      { day: "2026-12-03", rate: 30 },
    ]);
  } finally {
    await Promise.all([firstRun.close(), secondRun.close()]);
  }
});
