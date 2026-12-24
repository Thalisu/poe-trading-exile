import type {
  PoeNinjaScenario,
  Realm,
  TypeEconomy,
} from "@/test/factories/poe-ninja";
import type { FakeClock } from "@/test/mocks/clock";

export type ServedRequest = {
  url: string;
  startedAt: number;
  /** How many earlier requests had not answered yet when this one started; 0 means it did not overlap any. */
  inFlightAtStart: number;
  /** The request's `If-None-Match` header, or null when it sent none. */
  ifNoneMatch: string | null;
};

export type FakePoeNinja = {
  fetch: (input: URL, init?: RequestInit) => Promise<Response>;
  /** Every request received, in arrival order, with the clock time it started; unknown URLs included. */
  requests: ServedRequest[];
};

function json(
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Makes every URL `matches` accepts answer `status` (with `headers`) for its first `times` requests, then answer normally. */
export type Interruption = {
  matches: (url: URL) => boolean;
  status: number;
  headers?: Record<string, string>;
  times: number;
};

/** Cuts `league`'s sync run once with a 403 on the details request of `detailsId` in `type`: an error the client does not retry and the sync does not skip. */
export function cutDetailsRequest({
  league,
  type,
  detailsId,
}: {
  league: string;
  type: string;
  detailsId: string;
}): Interruption {
  return {
    matches: (url) =>
      url.pathname.endsWith("/details") &&
      url.searchParams.get("league") === league &&
      url.searchParams.get("type") === type &&
      url.searchParams.get("id") === detailsId,
    status: 403,
    times: 1,
  };
}

/** Cuts `league`'s Stash pass once with a 403 on the history request of `itemId` in the stash `type`: an error the client does not retry. */
export function cutStashHistoryRequest({
  league,
  type,
  itemId,
}: {
  league: string;
  type: string;
  itemId: string;
}): Interruption {
  return {
    matches: (url) =>
      url.pathname.endsWith("/stash/current/item/history") &&
      url.searchParams.get("league") === league &&
      url.searchParams.get("type") === type &&
      url.searchParams.get("id") === itemId,
    status: 403,
    times: 1,
  };
}

/** Makes poe.ninja answer 404 to `league`'s details request of `detailsId` in `type`, for its first `times` requests (default 1): an item the sync skips. */
export function missingDetails({
  league,
  type,
  detailsId,
  times = 1,
}: {
  league: string;
  type: string;
  detailsId: string;
  times?: number;
}): Interruption {
  return {
    matches: (url) =>
      url.pathname.endsWith("/details") &&
      url.searchParams.get("league") === league &&
      url.searchParams.get("type") === type &&
      url.searchParams.get("id") === detailsId,
    status: 404,
    times,
  };
}

/**
 * Cuts `league`'s sync run once on the details request of its Core pair's secondary item (Currency),
 * so the run stops before that league gets a Day 0 and leaves it awaiting one.
 * Throws when `economy` has no Core secondary item, so the cut can never silently miss.
 */
export function cutCoreSecondaryDetails({
  league,
  economy,
}: {
  league: string;
  economy: Record<string, TypeEconomy>;
}): Interruption {
  const { core } = economy.Currency.overview;
  const coreSecondaryDetailsId = core.items.find(
    ({ id }) => id === core.secondary,
  )?.detailsId;
  if (coreSecondaryDetailsId === undefined)
    throw new Error(`${league}'s Currency core has no secondary item to cut`);
  return cutDetailsRequest({
    league,
    type: "Currency",
    detailsId: coreSecondaryDetailsId,
  });
}

/** The `ETag` the fake answers `url` with when `etags` is on: deterministic, distinct per URL. */
export function etagFor(url: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < url.length; index += 1) {
    hash = Math.imul(hash ^ url.charCodeAt(index), 0x01000193) >>> 0;
  }
  return `"${hash.toString(16).padStart(8, "0")}-${url.length}"`;
}

/** The item id a details request in the fake's request log asked for, decoded from its URL against `economy`. */
export function detailsItemId(
  economy: Record<string, TypeEconomy>,
  url: string,
): string {
  const { searchParams } = new URL(url);
  return economy[searchParams.get("type") ?? ""].details[
    searchParams.get("id") ?? ""
  ].item.id;
}

/** The URLs of the details requests among `requests`, in their order. */
export function detailsUrls(requests: readonly { url: string }[]): string[] {
  return requests
    .map(({ url }) => url)
    .filter((url) => new URL(url).pathname.endsWith("/details"));
}

function notFound(): Response {
  return new Response("Not Found", { status: 404 });
}

/**
 * Stands in for poe.ninja's HTTP API, answering from `scenario` by URL.
 * Any URL the scenario does not cover answers 404 so a stray request shows.
 * With `etags`, each 200 answer carries `etagFor(url)`, and a request whose `If-None-Match` matches it answers 304 with no body.
 * A stash history answers with a `Date` of the clock's now and no `Age`, as an uncached answer; `stashHistoryHeaders` overrides either.
 */
export function fakePoeNinjaFetch(args: {
  scenario: PoeNinjaScenario;
  clock: FakeClock;
  interruptions?: readonly Interruption[];
  etags?: boolean;
  stashHistoryHeaders?: { readonly date?: string; readonly age?: string };
}): FakePoeNinja {
  const requests: ServedRequest[] = [];
  let inFlight = 0;
  const pending = (args.interruptions ?? []).map((interruption) => ({
    ...interruption,
    left: interruption.times,
  }));

  const fetch = async (input: URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input.toString());
    const ifNoneMatch = new Headers(init?.headers).get("if-none-match");
    requests.push({
      url: url.toString(),
      startedAt: args.clock.now(),
      inFlightAtStart: inFlight,
      ifNoneMatch,
    });
    inFlight += 1;
    try {
      // Answers on a later macrotask, like a real response, so a request started concurrently shows as in flight.
      await new Promise((resolve) => setTimeout(resolve, 0));
      return conditional(url, ifNoneMatch, answer(url));
    } finally {
      inFlight -= 1;
    }
  };

  const answer = (url: URL): Response => {
    const interruption = pending.find(
      ({ matches, left }) => left > 0 && matches(url),
    );
    if (interruption) {
      interruption.left -= 1;
      return new Response(null, {
        status: interruption.status,
        headers: interruption.headers,
      });
    }
    if (url.origin !== "https://poe.ninja") return notFound();
    const match = /^\/(poe1|poe2)\/api\/(.+)$/.exec(url.pathname);
    if (!match) return notFound();
    const realm = args.scenario[match[1] as Realm];
    if (!realm) return notFound();
    const route = match[2];

    if (route === "data/index-state") return json(realm.indexState);

    const league = url.searchParams.get("league");
    const type = url.searchParams.get("type");
    if (route === "economy/stash/current/item/overview") {
      const stash =
        league !== null && type !== null
          ? realm.stash?.[league]?.[type]
          : undefined;
      return stash ? json(stash.overview) : notFound();
    }
    if (route === "economy/stash/current/item/history") {
      const history =
        league !== null && type !== null
          ? realm.stash?.[league]?.[type]?.histories?.[
              url.searchParams.get("id") ?? ""
            ]
          : undefined;
      return history
        ? json(history, {
            date:
              args.stashHistoryHeaders?.date ??
              new Date(args.clock.now()).toUTCString(),
            ...(args.stashHistoryHeaders?.age === undefined
              ? {}
              : { age: args.stashHistoryHeaders.age }),
          })
        : notFound();
    }

    const economy =
      league !== null && type !== null
        ? realm.economies[league]?.[type]
        : undefined;
    if (!economy) return notFound();

    if (route === "economy/exchange/current/overview")
      return json(economy.overview);
    if (route === "economy/exchange/current/details") {
      const details = economy.details[url.searchParams.get("id") ?? ""];
      return details ? json(details) : notFound();
    }
    return notFound();
  };

  const conditional = (
    url: URL,
    ifNoneMatch: string | null,
    response: Response,
  ): Response => {
    if (!args.etags || response.status !== 200) return response;
    const etag = etagFor(url.toString());
    if (ifNoneMatch === etag)
      return new Response(null, { status: 304, headers: { etag } });
    response.headers.set("etag", etag);
    return response;
  };

  return { fetch, requests };
}

/** `cut` and every stash history request after it, so the run it cuts stores nothing from there on. */
export function cutOff(cut: Interruption): Interruption {
  let reached = false;
  return {
    ...cut,
    matches: (url) => {
      reached ||= cut.matches(url);
      return reached && url.pathname.endsWith("/stash/current/item/history");
    },
    times: Number.POSITIVE_INFINITY,
  };
}
