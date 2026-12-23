import { expect, test } from "vitest";

import {
  navbarLinks,
  notFoundAt,
  pageAtPath,
  readRealmPage,
  realmPageParams,
  realmPages,
} from "@/lib/site/realm-pages";

test("lists PoE 1's pages as Exchange, Stash and Cards, and PoE 2's as Exchange and Stash, in that order", () => {
  expect(realmPages({ realm: "poe1" })).toEqual([
    { realm: "poe1", page: "exchange" },
    { realm: "poe1", page: "stash" },
    { realm: "poe1", page: "cards" },
  ]);
  expect(realmPages({ realm: "poe2" })).toEqual([
    { realm: "poe2", page: "exchange" },
    { realm: "poe2", page: "stash" },
  ]);
});

test("knows the current page from the route, for every page of PoE 1 and of PoE 2", () => {
  expect(pageAtPath({ pathname: "/poe1" })).toEqual({
    realm: "poe1",
    page: "exchange",
  });
  expect(pageAtPath({ pathname: "/poe1/stash" })).toEqual({
    realm: "poe1",
    page: "stash",
  });
  expect(pageAtPath({ pathname: "/poe1/cards" })).toEqual({
    realm: "poe1",
    page: "cards",
  });
  expect(pageAtPath({ pathname: "/poe2" })).toEqual({
    realm: "poe2",
    page: "exchange",
  });
  expect(pageAtPath({ pathname: "/poe2/stash" })).toEqual({
    realm: "poe2",
    page: "stash",
  });
});

test("marks no page for a not-found address: PoE 2's Cards, an unknown page, an unknown Realm, or a path below a page", () => {
  expect(pageAtPath({ pathname: "/poe2/cards" })).toBeUndefined();
  expect(pageAtPath({ pathname: "/poe1/unknown" })).toBeUndefined();
  expect(pageAtPath({ pathname: "/poe3" })).toBeUndefined();
  expect(pageAtPath({ pathname: "/poe1/stash/extra" })).toBeUndefined();
  expect(pageAtPath({ pathname: "/" })).toBeUndefined();
});

test("opens every navbar page with the Base currency Chaos and nothing else from a page holding a full selection", () => {
  const links = navbarLinks({
    realm: "poe1",
    params: {
      base: "chaos",
      type: "Fragment",
      league: ["A", "B"],
      rankBy: "A",
      upTo: "7",
      lowVolume: "shown",
      item: "x",
    },
  });

  expect(links).toEqual([
    { ref: { realm: "poe1", page: "exchange" }, href: "/poe1?base=chaos" },
    { ref: { realm: "poe1", page: "stash" }, href: "/poe1/stash?base=chaos" },
    { ref: { realm: "poe1", page: "cards" }, href: "/poe1/cards?base=chaos" },
  ]);
});

test("opens every navbar page with the Base currency Divine from a page with no Base currency or a malformed one", () => {
  const divineLinks = [
    { ref: { realm: "poe2", page: "exchange" }, href: "/poe2?base=divine" },
    { ref: { realm: "poe2", page: "stash" }, href: "/poe2/stash?base=divine" },
  ];

  expect(navbarLinks({ realm: "poe2", params: {} })).toEqual(divineLinks);
  expect(navbarLinks({ realm: "poe2", params: { base: "gold" } })).toEqual(
    divineLinks,
  );
});

test("reads PoE 1's Cards page from the poe1 route segment, and no page from a segment that names no Realm or a Realm without Cards", () => {
  expect(readRealmPage({ segment: "poe1", page: "cards" })).toEqual({
    realm: "poe1",
    page: "cards",
  });
  expect(readRealmPage({ segment: "poe2", page: "stash" })).toEqual({
    realm: "poe2",
    page: "stash",
  });
  expect(readRealmPage({ segment: "poe2", page: "cards" })).toBeUndefined();
  expect(readRealmPage({ segment: "poe3", page: "cards" })).toBeUndefined();
});

test("lists PoE 1 alone as the Realm whose Cards page is prerendered, and both Realms for the Stash page", () => {
  expect(realmPageParams({ page: "cards" })).toEqual([{ realm: "poe1" }]);
  expect(realmPageParams({ page: "stash" })).toEqual([
    { realm: "poe1" },
    { realm: "poe2" },
  ]);
});

test("answers PoE 2's Cards address as not found because PoE 2 has no divination cards, and keeps PoE 2 as the navbar's Realm", () => {
  expect(notFoundAt({ pathname: "/poe2/cards" })).toEqual({
    kind: "no-divination-cards",
    realm: "poe2",
  });
});

test("answers any other unknown address with the generic not found, and PoE 1 as the navbar's Realm", () => {
  const generic = { kind: "page-not-found", realm: "poe1" };

  expect(notFoundAt({ pathname: "/poe3" })).toEqual(generic);
  expect(notFoundAt({ pathname: "/poe3/cards" })).toEqual(generic);
  expect(notFoundAt({ pathname: "/poe1/unknown" })).toEqual(generic);
  expect(notFoundAt({ pathname: "/poe2/unknown" })).toEqual(generic);
  expect(notFoundAt({ pathname: "/poe2/cards/extra" })).toEqual(generic);
});
