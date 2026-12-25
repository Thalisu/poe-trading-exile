import { z } from "zod";
import type { Brand, LeagueName } from "@/lib/economy/types";

/** Opaque token naming one state of a Realm's League data; compare by equality only. */
export type DataVersion = Brand<string, "DataVersion">;

const dataVersionSchema = z
  .string()
  .min(1)
  .transform((version) => version as DataVersion);

/** The query of a sync status poll: the Realm, the market the page ranks and the version the page shows. */
export const syncStatusQuerySchema = z.object({
  realm: z.enum(["poe1", "poe2"]),
  market: z.enum(["exchange", "stash"]),
  shown: dataVersionSchema,
});
export type SyncStatusQuery = z.infer<typeof syncStatusQuerySchema>;

const leagueItemsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unread") }),
  z.object({
    kind: z.literal("filling"),
    done: z.number().int().nonnegative(),
    total: z.number().int().positive(),
  }),
  z.object({ kind: z.literal("synced"), total: z.number().int().positive() }),
]);

/** How far a League's listed items have their history captured. */
export type LeagueItems = z.infer<typeof leagueItemsSchema>;

const stashProgressSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unread") }),
  z.object({
    kind: z.literal("filling"),
    done: z.number().int().nonnegative(),
    total: z.number().int().positive(),
  }),
  /** `ms` counts since the last full pass ended. */
  z.object({ kind: z.literal("synced"), ms: z.number().nonnegative() }),
]);

/** How far a League's Stash is captured. */
export type StashItems = z.infer<typeof stashProgressSchema>;

const historyStartSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("waiting-for-day-zero") }),
  z.object({ kind: z.literal("started") }),
]);

/** Whether a League's history has started; Day 0 unknown covers a Core pair not read yet and a Day 0 still awaited alike. */
export type HistoryStart = z.infer<typeof historyStartSchema>;

const dataAgeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("aged"), ms: z.number().nonnegative() }),
]);

/** The real age of the League's latest data. */
export type DataAge = z.infer<typeof dataAgeSchema>;

const leagueStatusSchema = z.object({
  league: z.string().transform((name) => name as LeagueName),
  standing: z.enum(["current", "ended"]),
  items: leagueItemsSchema,
  stash: stashProgressSchema,
  history: historyStartSchema,
  age: dataAgeSchema,
});

const leaguesSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("some"),
    leagues: z.tuple([leagueStatusSchema], leagueStatusSchema),
  }),
]);

const newerDataSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("available") }),
]);

/** Whether the store holds newer data than the page shows; "available" means the store's version differs from the one the page sent. */
export type NewerData = z.infer<typeof newerDataSchema>;

/** The answer of a sync status poll. */
export const syncStatusAnswerSchema = z.object({
  leagues: leaguesSchema,
  newerData: newerDataSchema,
});
export type SyncStatusAnswer = z.infer<typeof syncStatusAnswerSchema>;
export type Leagues = SyncStatusAnswer["leagues"];
export type LeagueStatus = z.infer<typeof leagueStatusSchema>;

/** The path of the sync status route for a poll; must match `app/api/sync-status/route.ts`. */
export function syncStatusPath({
  realm,
  market,
  shown,
}: SyncStatusQuery): string {
  return `/api/sync-status?${new URLSearchParams({ realm, market, shown }).toString()}`;
}
