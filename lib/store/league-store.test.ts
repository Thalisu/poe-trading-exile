// @vitest-environment node
import net from "node:net";
import { afterAll, beforeEach, expect, test } from "vitest";
import { type EconomyType, REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import { syncRealms } from "@/lib/sync/sync-realms";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  asLoggedInSiteReader,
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

const SSL_REQUEST_CODE = 80877103;
const GSSENC_REQUEST_CODE = 80877104;

type PostgresRelay = {
  databaseUrl: string;
  parsedStatementNames: string[];
  close(): Promise<void>;
};

/**
 * A TCP relay in front of the local database that records the statement name of every frontend Parse message;
 * an unnamed statement, the only kind a transaction-mode pooler can serve, has an empty name.
 */
async function postgresRelay(): Promise<PostgresRelay> {
  const upstream = new URL(localSupabaseDatabaseUrl);
  const parsedStatementNames: string[] = [];
  const sockets = new Set<net.Socket>();

  const server = net.createServer((client) => {
    const database = net.connect({
      host: upstream.hostname,
      port: Number(upstream.port),
    });
    sockets.add(client);
    sockets.add(database);
    let pending = Buffer.alloc(0);
    let untyped = true;

    client.on("data", (chunk: Buffer) => {
      database.write(chunk);
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        if (untyped) {
          if (pending.length < 8) return;
          const length = pending.readInt32BE(0);
          if (pending.length < length) return;
          const code = pending.readInt32BE(4);
          untyped = code === SSL_REQUEST_CODE || code === GSSENC_REQUEST_CODE;
          pending = pending.subarray(length);
          continue;
        }
        if (pending.length < 5) return;
        const length = pending.readInt32BE(1);
        if (pending.length < 1 + length) return;
        if (String.fromCharCode(pending[0]) === "P") {
          const body = pending.subarray(5, 1 + length);
          parsedStatementNames.push(
            body.subarray(0, body.indexOf(0)).toString("utf8"),
          );
        }
        pending = pending.subarray(1 + length);
      }
    });
    database.on("data", (chunk) => client.write(chunk));
    client.on("close", () => database.destroy());
    database.on("close", () => client.destroy());
    client.on("error", () => database.destroy());
    database.on("error", () => client.destroy());
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("The relay is not listening on a TCP port");
  const relayed = new URL(localSupabaseDatabaseUrl);
  relayed.port = String(address.port);

  return {
    databaseUrl: relayed.toString(),
    parsedStatementNames,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test("the store runs every query as an unnamed statement, so a transaction-mode connection pooler can serve it, and still reads back what it wrote", async () => {
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: leagueEconomy("poe1", REALM_TYPES.poe1) },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const relay = await postgresRelay();
  const store = connectStore({ databaseUrl: relay.databaseUrl });

  try {
    await syncRealms({ realms: ["poe1"], fetch: poeNinja.fetch, clock, store });
    const progress = await store.leagueProgress({ realm: "poe1" });

    expect(
      progress.map(({ league }) => `${league.realm}/${league.name}`),
    ).toEqual(["poe1/Covens"]);
    expect(progress[0].items.found).toBeGreaterThan(0);
    expect(progress[0].items.synced).toBe(progress[0].items.found);
  } finally {
    await store.close();
    await relay.close();
  }

  expect(relay.parsedStatementNames.length).toBeGreaterThan(0);
  expect(relay.parsedStatementNames.filter((name) => name !== "")).toEqual([]);
});

test("rankingInputs gives each synced item the image path poe.ninja's overview lists for it", async () => {
  const type = "Fragment";
  const economies = leagueEconomy("poe1", REALM_TYPES.poe1);
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: economies },
    },
  };
  const { overview } = economies[type];
  const imageByItemId = new Map(
    [...overview.core.items, ...overview.items].map((item) => [
      item.id,
      item.image,
    ]),
  );
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: ["poe1"], fetch: poeNinja.fetch, clock, store });
    const [covens] = await store.leagueStates({ realm: "poe1" });
    if (covens?.start.kind !== "known")
      throw new Error(
        "expected the synced League to have its Core pair and Day 0",
      );

    const inputs = await store.rankingInputs({
      league: covens.league,
      type,
      throughDay: leagueDay(2),
      base: covens.start.corePair.primary,
    });

    expect(inputs.kind).toBe("read");
    const items = inputs.kind === "read" ? inputs.items : [];
    expect(items.map(({ itemId }) => itemId)).toEqual(
      expect.arrayContaining(overview.items.map(({ id }) => id)),
    );
    expect(items).toEqual(
      items.map(({ itemId }) =>
        expect.objectContaining({
          itemId,
          image: imageByItemId.get(itemId) ?? null,
        }),
      ),
    );
  } finally {
    await store.close();
  }
});

/**
 * Seeds League Covens (Core pair divine/chaos, Day 0 2026-01-01) with the synced items 'divine' and 'item-1'..'item-300'
 * plus `alsoPricedInDivine`, all of `type`; every item but 'divine' gets 100 days of history in pair 'divine'.
 */
async function seedCovensOf300Items({
  type,
  alsoPricedInDivine,
}: {
  type: EconomyType;
  alsoPricedInDivine: string[];
}): Promise<void> {
  const sql = localDatabase();
  await sql`
    insert into leagues (realm, name, standing, core_primary, core_secondary, day_zero)
    values ('poe1', 'Covens', 'current', 'divine', 'chaos', '2026-01-01')
  `;
  await sql`
    insert into items (realm, league, item_id, details_id, type, name, history_synced_at)
    select 'poe1', 'Covens', item_id, item_id, ${type}, item_id, now()
    from (
      select 'divine' as item_id
      union all
      select 'item-' || n from generate_series(1, 300) as n
      union all
      select unnest(${alsoPricedInDivine}::text[])
    ) as seeded
  `;
  await sql`insert into currencies (item_id) values ('divine'), ('chaos') on conflict do nothing`;
  await sql`
    insert into item_history (item_row_id, pair_id, days, rates, volumes)
    select i.id, c.id, array_agg(date '2026-01-01' + d order by d), array_agg(1 + n + d order by d), array_agg(10 order by d)
    from (
      select 'item-' || n as item_id, n from generate_series(1, 300) as n
      union all
      select item_id, 0 from unnest(${alsoPricedInDivine}::text[]) as item_id
    ) as priced
    join items i using (item_id)
    join currencies c on c.item_id = 'divine',
      generate_series(0, 99) as d
    group by i.id, c.id
  `;
}

test("rankingInputs answers within one second for a League of 300 items with 100 days of history each", async () => {
  const [type] = REALM_TYPES.poe1;
  await seedCovensOf300Items({ type, alsoPricedInDivine: [] });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    const [covens] = await store.leagueStates({ realm: "poe1" });
    if (covens?.start.kind !== "known")
      throw new Error(
        "expected the seeded League to have its Core pair and Day 0",
      );

    const startedAt = performance.now();
    const inputs = await store.rankingInputs({
      league: covens.league,
      type,
      throughDay: leagueDay(99),
      base: covens.start.corePair.primary,
    });
    const elapsed = performance.now() - startedAt;

    expect(inputs.kind).toBe("read");
    expect(inputs.kind === "read" ? inputs.items.length : 0).toBe(300);
    expect(elapsed).toBeLessThan(1000);
  } finally {
    await store.close();
  }
}, 60000);

test("rankingInputs answers within one second for a League of 300 items with 100 days of history each when the Base is not the Pivot and has its own 100 days against it", async () => {
  const [type] = REALM_TYPES.poe1;
  await seedCovensOf300Items({ type, alsoPricedInDivine: ["chaos"] });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    const [covens] = await store.leagueStates({ realm: "poe1" });
    if (covens?.start.kind !== "known")
      throw new Error(
        "expected the seeded League to have its Core pair and Day 0",
      );

    const startedAt = performance.now();
    const inputs = await store.rankingInputs({
      league: covens.league,
      type,
      throughDay: leagueDay(99),
      base: covens.start.corePair.secondary,
    });
    const elapsed = performance.now() - startedAt;

    expect(inputs.kind).toBe("read");
    // The 300 items, the Base and the Pivot.
    expect(inputs.kind === "read" ? inputs.items.length : 0).toBe(302);
    const base = inputs.kind === "read" ? inputs.base : null;
    expect(base?.kind).toBe("rates");
    expect(base?.kind === "rates" ? base.points : []).toHaveLength(100);
    expect(elapsed).toBeLessThan(1000);
  } finally {
    await store.close();
  }
}, 60000);

/**
 * Seeds 'League 1'..'League 20' in poe1 (Core pair divine/chaos, Day 0 2026-01-01), each with the synced items
 * 'item-1'..'item-500' and 100 days of history for every item in pairs 'divine' and 'chaos', then analyzes them.
 */
async function seedTwentyLeaguesOf500Items(): Promise<void> {
  const [type] = REALM_TYPES.poe1;
  const sql = localDatabase();
  await sql`
    insert into leagues (realm, name, standing, core_primary, core_secondary, day_zero)
    select 'poe1', 'League ' || l, 'current', 'divine', 'chaos', '2026-01-01'
    from generate_series(1, 20) as l
  `;
  await sql`
    insert into items (realm, league, item_id, details_id, type, name, history_synced_at)
    select 'poe1', 'League ' || l, 'item-' || n, 'item-' || n, ${type}, 'item-' || n, now()
    from generate_series(1, 20) as l, generate_series(1, 500) as n
  `;
  await sql`insert into currencies (item_id) values ('divine'), ('chaos') on conflict do nothing`;
  await sql`
    insert into item_history (item_row_id, pair_id, days, rates, volumes)
    select i.id, c.id, array_agg(date '2026-01-01' + d order by d), array_agg(1 + n + d order by d), array_agg(10 order by d)
    from generate_series(1, 500) as n
    join items i on i.item_id = 'item-' || n
    join currencies c on c.item_id in ('divine', 'chaos'),
      generate_series(0, 99) as d
    group by i.id, c.id
  `;
  await sql`analyze items, item_history`;
}

test("leagueReports answers within 50 ms for 20 Leagues of 500 items with 100 days of history on two pairs each", async () => {
  await seedTwentyLeaguesOf500Items();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await store.leagueStates({ realm: "poe1" });

    const startedAt = performance.now();
    const reports = await store.leagueReports({ realm: "poe1" });
    const elapsed = performance.now() - startedAt;

    expect(reports).toHaveLength(20);
    expect(reports.map(({ lastLeagueDay }) => lastLeagueDay)).toEqual(
      Array.from({ length: 20 }, () => leagueDay(99)),
    );
    expect(elapsed).toBeLessThan(50);
  } finally {
    await store.close();
  }
}, 120000);

test("leagueReports read by the site as site_reader answers within 50 ms for 20 Leagues of 500 items with 100 days of history on two pairs each", async () => {
  await seedTwentyLeaguesOf500Items();

  const { reports, elapsed } = await asLoggedInSiteReader(
    async (_session, databaseUrl) => {
      const reader = connectReader({ databaseUrl });
      try {
        // Opens the connection before the clock starts: no poe2 League exists, so this reads no history.
        await reader.leagueReports({ realm: "poe2" });

        const startedAt = performance.now();
        const reports = await reader.leagueReports({ realm: "poe1" });
        return { reports, elapsed: performance.now() - startedAt };
      } finally {
        await reader.close();
      }
    },
  );

  expect(reports).toHaveLength(20);
  expect(reports.map(({ lastLeagueDay }) => lastLeagueDay)).toEqual(
    Array.from({ length: 20 }, () => leagueDay(99)),
  );
  expect(elapsed).toBeLessThan(50);
}, 120000);

/**
 * Seeds League Covens (Core pair divine/chaos, Day 0 2026-01-01) with 5,000 synced items of `largeType`, each with 100
 * days of history in pairs 'divine' and 'chaos' (one million rows), and the synced items 'ranked-1'..'ranked-5' of
 * `smallType` with 100 days of history in pair 'divine', then analyzes them.
 */
async function seedCovensWithOneLargeAndOneSmallType({
  largeType,
  smallType,
}: {
  largeType: EconomyType;
  smallType: EconomyType;
}): Promise<void> {
  const sql = localDatabase();
  await sql`
    insert into leagues (realm, name, standing, core_primary, core_secondary, day_zero)
    values ('poe1', 'Covens', 'current', 'divine', 'chaos', '2026-01-01')
  `;
  await sql`
    insert into items (realm, league, item_id, details_id, type, name, history_synced_at)
    select 'poe1', 'Covens', 'large-' || n, 'large-' || n, ${largeType}, 'large-' || n, now()
    from generate_series(1, 5000) as n
    union all
    select 'poe1', 'Covens', 'ranked-' || n, 'ranked-' || n, ${smallType}, 'ranked-' || n, now()
    from generate_series(1, 5) as n
  `;
  await sql`insert into currencies (item_id) values ('divine'), ('chaos') on conflict do nothing`;
  await sql`
    insert into item_history (item_row_id, pair_id, days, rates, volumes)
    select i.id, c.id, array_agg(date '2026-01-01' + d order by d), array_agg(1 + n + d order by d), array_agg(10 order by d)
    from generate_series(1, 5000) as n
    join items i on i.item_id in ('large-' || n, 'ranked-' || n)
    join currencies c on c.item_id = 'divine' or (c.item_id = 'chaos' and i.item_id like 'large-%'),
      generate_series(0, 99) as d
    group by i.id, c.id
  `;
  await sql`analyze items, item_history`;
}

test("rankingInputs read by the site as site_reader answers within 50 ms for a small type of a League whose other types hold a large history, and reports the League's last stored day", async () => {
  const [largeType, smallType] = REALM_TYPES.poe1;
  await seedCovensWithOneLargeAndOneSmallType({ largeType, smallType });

  const { inputs, elapsed } = await asLoggedInSiteReader(
    async (_session, databaseUrl) => {
      const reader = connectReader({ databaseUrl });
      try {
        const [covens] = await reader.leagueReports({ realm: "poe1" });
        if (covens?.start.kind !== "known")
          throw new Error(
            "expected the seeded League to have its Core pair and Day 0",
          );

        const startedAt = performance.now();
        const inputs = await reader.rankingInputs({
          league: covens.league,
          type: smallType,
          throughDay: leagueDay(3),
          base: covens.start.corePair.primary,
        });
        return { inputs, elapsed: performance.now() - startedAt };
      } finally {
        await reader.close();
      }
    },
  );

  expect(inputs.kind === "read" ? inputs.lastDay : inputs.kind).toBe(
    "2026-04-10",
  );
  expect(
    inputs.kind === "read" ? inputs.items.map(({ itemId }) => itemId) : [],
  ).toEqual(["ranked-1", "ranked-2", "ranked-3", "ranked-4", "ranked-5"]);
  expect(elapsed).toBeLessThan(50);
}, 300000);
