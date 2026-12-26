// @vitest-environment node
import { expect, test } from "vitest";
import {
  ageOn,
  itemLabel,
  itemsOn,
  overviewHref,
  variantOf,
  type PageSelection,
} from "@/app/_ranking/market";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import {
  averageListings,
  leagueDay,
  volume,
  type Realm,
} from "@/lib/economy/types";
import { indexStateSchema } from "@/lib/poe-ninja/schemas";
import { stashOverviewSchema } from "@/lib/poe-ninja/stash-schemas";
import type { RankedItem } from "@/lib/ranking/contract";
import type { LeagueStatus } from "@/lib/sync-status/contract";
import { indexStateLeague } from "@/test/factories/poe-ninja";
import { stashOverview } from "@/test/factories/stash";

const league = indexStateSchema.parse({
  economyLeagues: [indexStateLeague("poe1", "Mirage")],
  oldEconomyLeagues: [],
}).economyLeagues[0].name;

const [sixLinked, unlinked] = stashOverviewSchema({ realm: "poe1" }).parse(
  stashOverview("poe1", [
    { id: 1001, name: "Kaom's Heart", links: 6 },
    { id: 1002, name: "Kaom's Heart" },
  ]),
).items;

const exchangeItem: RankedItem = {
  itemId: BASE_CURRENCY_ITEMS.divine,
  name: "Divine Orb",
  image: null,
};

test.each([
  {
    of: "a Stash item with a variant",
    item: sixLinked,
    variant: "6 links",
    label: "Kaom's Heart, 6 links",
  },
  {
    of: "a Stash item without a variant",
    item: unlinked,
    variant: null,
    label: "Kaom's Heart",
  },
  {
    of: "an Exchange item",
    item: exchangeItem,
    variant: null,
    label: "Divine Orb",
  },
])("labels $of as $label", ({ item, variant, label }) => {
  expect(variantOf(item)).toBe(variant);
  expect(itemLabel(item)).toBe(label);
});

const status: LeagueStatus = {
  league,
  standing: "current",
  items: { kind: "synced", total: 300 },
  stash: { kind: "filling", done: 4, total: 29 },
  history: { kind: "started" },
  age: { kind: "aged", ms: 60_000 },
};

test("gives each page the progress of its own market's items", () => {
  expect(itemsOn("exchange", status)).toEqual({ kind: "synced", total: 300 });
  expect(itemsOn("stash", status)).toEqual({
    kind: "filling",
    done: 4,
    total: 29,
  });
});

test("ages the Exchange page by the League's data and the Stash page by its last full pass", () => {
  const synced: LeagueStatus = {
    ...status,
    stash: { kind: "synced", ms: 7_200_000 },
  };

  expect(ageOn("exchange", synced)).toEqual({ kind: "aged", ms: 60_000 });
  expect(ageOn("stash", synced)).toEqual({ kind: "aged", ms: 7_200_000 });
});

test.each<LeagueStatus["stash"]>([
  { kind: "unread" },
  { kind: "filling", done: 4, total: 29 },
])(
  "gives the Stash page no age while its Stash is $kind, even if the Exchange has one",
  (stash) => {
    expect(ageOn("stash", { ...status, stash })).toEqual({ kind: "none" });
  },
);

const leagueControls = {
  leagues: { current: [{ name: league, checked: true }], ended: [] },
  upToRange: { first: leagueDay(1), last: leagueDay(10) },
  askedUpTo: leagueDay(3),
};

const sharedQuery = {
  base: "divine",
  leagues: { kind: "some", rankBy: league, others: [] },
  upTo: leagueDay(3),
} as const;

const exchangePage = (realm: Realm): PageSelection => ({
  market: "exchange",
  selection: {
    ...leagueControls,
    query: {
      ...sharedQuery,
      realm,
      type: "Currency",
      lowVolume: "hidden",
      volumeFloor: volume(10),
    },
    types: REALM_TYPES[realm],
    item: BASE_CURRENCY_ITEMS.chaos,
  },
});

const stashPage = (realm: Realm): PageSelection => ({
  market: "stash",
  selection: {
    ...leagueControls,
    query: {
      ...sharedQuery,
      realm,
      type: STASH_TYPES[realm][0],
      fewListings: "hidden",
      listingFloor: averageListings(10),
    },
    types: STASH_TYPES[realm],
    item: unlinked.itemId,
  },
});

test.each([
  {
    page: exchangePage("poe1"),
    item: BASE_CURRENCY_ITEMS.divine,
    path: "/poe1",
    type: "Currency",
    opened: "divine",
  },
  {
    page: exchangePage("poe2"),
    item: BASE_CURRENCY_ITEMS.divine,
    path: "/poe2",
    type: "Currency",
    opened: "divine",
  },
  {
    page: stashPage("poe1"),
    item: sixLinked.itemId,
    path: "/poe1/stash",
    type: "UniqueWeapon",
    opened: "1001",
  },
  {
    page: stashPage("poe2"),
    item: sixLinked.itemId,
    path: "/poe2/stash",
    type: "UniqueWeapons",
    opened: "1001",
  },
])(
  "opens an item's overview, or closes the open one, on the page at $path",
  ({ page, item, path, type, opened }) => {
    const addressed = (href: string) => {
      const { pathname, searchParams } = new URL(
        href,
        "https://trading.example",
      );
      return {
        path: pathname,
        type: searchParams.get("type"),
        league: searchParams.getAll("league"),
        item: searchParams.getAll("item"),
      };
    };

    expect(addressed(overviewHref(page, item))).toEqual({
      path,
      type,
      league: ["Mirage"],
      item: [opened],
    });
    expect(addressed(overviewHref(page, undefined))).toEqual({
      path,
      type,
      league: ["Mirage"],
      item: [],
    });
  },
);
