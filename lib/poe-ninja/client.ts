import type { Clock } from "@/lib/clock";
import { z } from "zod";
import type { EconomyType, StashType } from "@/lib/economy/realms";
import type {
  Brand,
  DetailsId,
  IsoDay,
  LeagueName,
  LeagueRef,
  Realm,
  StashItemId,
  StashOverview,
  StashPoint,
} from "@/lib/economy/types";
import {
  detailsSchema,
  etagSchema,
  indexStateSchema,
  overviewSchema,
  type IndexState,
  type ItemDetails,
  type Overview,
} from "@/lib/poe-ninja/schemas";
import {
  stashHistorySchema,
  stashOverviewSchema,
} from "@/lib/poe-ninja/stash-schemas";

export type Fetch = (input: URL, init?: RequestInit) => Promise<Response>;

export type PoeNinjaFailure =
  | { kind: "http"; url: string; status: number }
  | { kind: "schema"; url: string; issues: readonly string[] }
  | {
      readonly kind: "exhausted";
      readonly url: string;
      readonly status: number;
      readonly attempts: number;
    };

function failureMessage(failure: PoeNinjaFailure): string {
  switch (failure.kind) {
    case "http":
      return `poe.ninja answered ${failure.status} for ${failure.url}`;
    case "schema":
      return `poe.ninja body for ${failure.url} failed validation: ${failure.issues.join("; ")}`;
    case "exhausted":
      return `poe.ninja still answered ${failure.status} for ${failure.url} after ${failure.attempts} attempts`;
    default: {
      const _exhaustive: never = failure;
      return _exhaustive;
    }
  }
}

export class PoeNinjaError extends Error {
  readonly failure: PoeNinjaFailure;

  constructor(failure: PoeNinjaFailure) {
    super(failureMessage(failure));
    this.name = "PoeNinjaError";
    this.failure = failure;
  }
}

/** Whether `error` is poe.ninja answering 404. */
export function isMissing(error: unknown): boolean {
  return (
    error instanceof PoeNinjaError &&
    error.failure.kind === "http" &&
    error.failure.status === 404
  );
}

/** The validator poe.ninja names an answer with in its `ETag` header. */
export type Etag = Brand<string, "Etag">;

/**
 * What a request answered: a `fresh` answer with the `ETag` it came with (null when poe.ninja sent none),
 * or `unchanged` when poe.ninja answered 304 to the `If-None-Match` the request carried.
 */
export type Conditional<T> =
  | { readonly kind: "fresh"; readonly value: T; readonly etag: Etag | null }
  | { readonly kind: "unchanged" };

/** `missing`: poe.ninja lists the item but answers 404 for its history. */
export type StashHistoryAnswer =
  Conditional<readonly StashPoint[]> | { readonly kind: "missing" };

/**
 * Each call takes the `etag` stored for an answer to its URL, or null when none is stored; a non-null
 * `etag` is sent as `If-None-Match`.
 */
export type PoeNinjaClient = {
  indexState(args: {
    realm: Realm;
    etag: Etag | null;
  }): Promise<Conditional<IndexState>>;
  overview(args: {
    realm: Realm;
    league: LeagueName;
    type: EconomyType;
    etag: Etag | null;
  }): Promise<Conditional<Overview>>;
  details(args: {
    realm: Realm;
    league: LeagueName;
    type: EconomyType;
    detailsId: DetailsId;
    etag: Etag | null;
  }): Promise<Conditional<ItemDetails>>;
  stashOverview(args: {
    league: LeagueRef;
    type: StashType;
    etag: Etag | null;
  }): Promise<Conditional<StashOverview>>;
  stashHistory(args: {
    league: LeagueRef;
    type: StashType;
    itemId: StashItemId;
    /** The last day of an ended League, which its history counts its days back from; null for a current League. */
    lastDay: IsoDay | null;
    etag: Etag | null;
  }): Promise<StashHistoryAnswer>;
};

const REQUEST_INTERVAL_MS = 1000;

const BACKOFF = {
  initialDelayMs: 2_000,
  maxDelayMs: 300_000,
  maxAttempts: 6,
} as const;

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

function retryAfterMs(
  header: string | null,
  attemptStartedAt: number,
): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - attemptStartedAt);
}

/** The UTC day an answer was generated on, which a cache may have held since; undefined without a valid `Date`. */
function generatedDay(headers: Headers): IsoDay | undefined {
  const date = Date.parse(headers.get("Date") ?? "");
  if (Number.isNaN(date)) return undefined;
  const age = headers.get("Age")?.trim() ?? "";
  const ageMs = /^\d+$/.test(age) ? Number(age) * 1000 : 0;
  return new Date(date - ageMs).toISOString().slice(0, 10) as IsoDay;
}

/**
 * Every request of one client goes through a single serial queue: a request starts once the previous
 * one has answered and at least `REQUEST_INTERVAL_MS` after the previous one started. A 429 or 5xx
 * answer is retried on the same turn of the queue after waits that start at `BACKOFF.initialDelayMs`
 * and double each time, or at the wait a `Retry-After` header names (delta-seconds or HTTP-date) when the
 * answer carries a valid one; the wait replaces the pacing gap. It throws an `exhausted` `PoeNinjaError`
 * after `BACKOFF.maxAttempts` attempts or once a wait would exceed `BACKOFF.maxDelayMs`. A retry re-sends
 * the same `If-None-Match`. A 304 to a request sent with an etag reads as `unchanged`; a 304 to one sent
 * without an etag throws an `http` `PoeNinjaError`.
 */
export function createPoeNinjaClient(deps: {
  fetch: Fetch;
  clock: Clock;
}): PoeNinjaClient {
  let queueTail: Promise<unknown> = Promise.resolve();
  let lastStartedAt: number | undefined;

  function read<Output>(
    url: URL,
    schemaFor: (response: Response) => z.ZodType<Output>,
    etag: Etag | null,
  ): Promise<Conditional<Output>> {
    const result = queueTail.then(() => paced(url, schemaFor, etag));
    queueTail = result.catch(() => undefined);
    return result;
  }

  async function paced<Output>(
    url: URL,
    schemaFor: (response: Response) => z.ZodType<Output>,
    etag: Etag | null,
  ): Promise<Conditional<Output>> {
    const headers: Record<string, string> =
      etag === null ? {} : { "If-None-Match": etag };
    let gapMs = REQUEST_INTERVAL_MS;
    let response: Response;
    for (let attempt = 1; ; attempt++) {
      if (lastStartedAt !== undefined) {
        const remaining = lastStartedAt + gapMs - deps.clock.now();
        if (remaining > 0) await deps.clock.sleep(remaining);
      }
      lastStartedAt = deps.clock.now();
      response = await deps.fetch(url, { headers });
      if (response.status === 304 && etag !== null)
        return { kind: "unchanged" };
      if (response.ok) break;
      if (!isRetryable(response.status)) {
        throw new PoeNinjaError({
          kind: "http",
          url: url.toString(),
          status: response.status,
        });
      }
      gapMs =
        retryAfterMs(response.headers.get("Retry-After"), lastStartedAt) ??
        BACKOFF.initialDelayMs * 2 ** (attempt - 1);
      if (attempt >= BACKOFF.maxAttempts || gapMs > BACKOFF.maxDelayMs) {
        throw new PoeNinjaError({
          kind: "exhausted",
          url: url.toString(),
          status: response.status,
          attempts: attempt,
        });
      }
    }
    const parsed = schemaFor(response).safeParse(await response.json());
    if (!parsed.success) {
      throw new PoeNinjaError({
        kind: "schema",
        url: url.toString(),
        issues: parsed.error.issues.map(
          (issue) => `${issue.path.join(".")}: ${issue.message}`,
        ),
      });
    }
    const answered = etagSchema.safeParse(response.headers.get("ETag"));
    return {
      kind: "fresh",
      value: parsed.data,
      etag: answered.success ? answered.data : null,
    };
  }

  return {
    indexState: ({ realm, etag }) =>
      read(
        new URL(`https://poe.ninja/${realm}/api/data/index-state`),
        () => indexStateSchema,
        etag,
      ),
    overview({ realm, league, type, etag }) {
      const url = new URL(
        `https://poe.ninja/${realm}/api/economy/exchange/current/overview`,
      );
      url.searchParams.set("league", league);
      url.searchParams.set("type", type);
      return read(url, () => overviewSchema, etag);
    },
    details({ realm, league, type, detailsId, etag }) {
      const url = new URL(
        `https://poe.ninja/${realm}/api/economy/exchange/current/details`,
      );
      url.searchParams.set("league", league);
      url.searchParams.set("type", type);
      url.searchParams.set("id", detailsId);
      return read(url, () => detailsSchema, etag);
    },
    stashOverview({ league, type, etag }) {
      const url = new URL(
        `https://poe.ninja/${league.realm}/api/economy/stash/current/item/overview`,
      );
      url.searchParams.set("league", league.name);
      url.searchParams.set("type", type);
      return read(
        url,
        () => stashOverviewSchema({ realm: league.realm }),
        etag,
      );
    },
    stashHistory({ league, type, itemId, lastDay, etag }) {
      const url = new URL(
        `https://poe.ninja/${league.realm}/api/economy/stash/current/item/history`,
      );
      url.searchParams.set("league", league.name);
      url.searchParams.set("type", type);
      url.searchParams.set("id", itemId);
      return read(
        url,
        (response) => {
          const countedFrom = lastDay ?? generatedDay(response.headers);
          if (countedFrom === undefined) {
            throw new PoeNinjaError({
              kind: "schema",
              url: url.toString(),
              issues: ["Date header: missing or not a valid date"],
            });
          }
          return stashHistorySchema({ countedFrom });
        },
        etag,
      ).catch((error: unknown): StashHistoryAnswer => {
        if (isMissing(error)) return { kind: "missing" };
        throw error;
      });
    },
  };
}
