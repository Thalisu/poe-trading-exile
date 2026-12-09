import { expect, test } from "vitest";

import { realmPages } from "@/lib/site/realm-pages";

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
