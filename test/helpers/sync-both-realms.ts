import { expect } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { syncRealms } from "@/lib/sync/sync-realms";
import type { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";

/**
 * Syncs both Realms into `store` with a current and an ended League each, and asserts every League's stored start is its first day.
 * `days` sets how many daily rates a League's history serves, by Realm and League name; a League it leaves out serves the factory's default.
 */
export async function syncBothRealms(
  store: ReturnType<typeof connectStore>,
  options: { days?: Partial<Record<Realm, Record<string, number>>> } = {},
): Promise<void> {
  const realmLeagues = {
    poe1: { current: ["Covens"], ended: ["Affliction", "Mirage"] },
    poe2: {
      current: ["HC Runes of Aldur", "Runes of Aldur"],
      ended: ["Dawn of the Hunt", "Rise of the Abyssal"],
    },
  } as const;
  const firstDays: Record<Realm, Record<string, string>> = {
    poe1: {
      Covens: "2026-11-20",
      Mirage: "2026-06-01",
      Affliction: "2026-01-10",
    },
    poe2: {
      "Runes of Aldur": "2026-11-20",
      "HC Runes of Aldur": "2026-11-20",
      "Rise of the Abyssal": "2026-06-01",
      "Dawn of the Hunt": "2026-01-10",
    },
  };
  const realms: readonly Realm[] = ["poe1", "poe2"];
  const scenario: PoeNinjaScenario = Object.fromEntries(
    realms.map((realm) => [
      realm,
      {
        indexState: {
          economyLeagues: realmLeagues[realm].current.map((name) =>
            indexStateLeague(realm, name),
          ),
          oldEconomyLeagues: realmLeagues[realm].ended.map((name) =>
            indexStateLeague(realm, name),
          ),
          buildLeagues: [],
        },
        economies: Object.fromEntries(
          Object.entries(firstDays[realm]).map(([name, firstDay]) => [
            name,
            leagueEconomy(realm, REALM_TYPES[realm], {
              firstDay,
              days: options.days?.[realm]?.[name],
            }),
          ]),
        ),
      },
    ]),
  );

  const clock = fakeClock();
  await syncRealms({
    realms: [...realms],
    fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
    clock,
    store,
  });
  for (const realm of realms) {
    const reports = await store.leagueReports({ realm });
    for (const [name, firstDay] of Object.entries(firstDays[realm])) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored in ${realm}`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }
  }
}
